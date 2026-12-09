// src/app/(app)/order/[id].tsx
// "Order details" - sharp rectangle layout: status panel + flat progress,
// numbered-free section panels, table style summary, rectangle modals.
// Functionality same: Track, Cancel order, Return/Replace, Cancel return request,
// Invoice, Buy it again, Write a review, realtime socket updates.
// Theme: CHAI-WAN (white + black + gold), Checkout screen jaisa.
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  Animated,
  Easing,
  Image,
  KeyboardAvoidingView,
  Modal,
  Pressable,
  RefreshControl,
  ScrollView,
  StatusBar,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { useLocalSearchParams, useRouter, type Href } from "expo-router";
import { useDispatch } from "react-redux";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import { format, isValid } from "date-fns";
import Toast from "react-native-toast-message";
import * as Sharing from "expo-sharing";
// SDK 54+ me purane FileSystem functions "expo-file-system/legacy" se aate hain.
// Agar SDK 53 ya usse purana hai to isko "expo-file-system" kar do.
import * as FileSystem from "expo-file-system/legacy";
import * as ImagePicker from "expo-image-picker";
import { Buffer } from "buffer";

// File: src/app/(app)/order/[id].tsx  ->  src/ tak 3 level upar
import API from "../../../utils/axiosInstance";
import socket from "../../../utils/socket";
import { buyAgainOrder } from "../../../redux/slices/cartSlice";
import { submitReview } from "../../../utils/reviewApi";

/* =========================================================
   CONFIG
========================================================= */

// .env: EXPO_PUBLIC_API_URL=https://ecomapi.disgenservices.in/api/v1
const API_URL = (process.env.EXPO_PUBLIC_API_URL ?? "").replace(/\/+$/, "");
// Images server root se aati hain (/api/v1 ke bina)
const IMAGE_BASE = API_URL.replace(/\/api\/v1$/, "");

// Apne routes ke hisaab se badlo
const ROUTES = {
  orders: "/(app)/(tabs)/orders",
  cart: "/(app)/(tabs)/cart",
  product: (id: Id) => `/product/${id}`,
} as const;

/* CHAI-WAN palette: white + black + gold */
const C = {
  bg: "#f4f2ec",
  card: "#ffffff",
  ink: "#16140f",
  black: "#111111", // navy chahiye to "#0b1b33"
  sub: "#6b6558",
  faint: "#a39c8c",
  border: "#e2ddcf",
  divider: "#eeebe1",
  panel: "#fbfaf6",
  gold: "#c2912a",
  goldDark: "#9a7019",
  goldSoft: "#fbf4e3",
  goldLine: "#ecd9a8",
  green: "#15803d",
  greenSoft: "#e8f6ee",
  red: "#c0392b",
  redSoft: "#fdeeee",
  redLine: "#f3c9c4",
  amber: "#b45309",
  amberSoft: "#fff6e8",
};

// Corner shape: 0 = sharp rectangle
const R = 0;

// Backend enum order: Processing, Soon, Shipped, Delivered, Cancelled
const STATUS_STEPS = ["Processing", "Soon", "Shipped", "Delivered"];
const STEP_LABEL: Record<string, string> = { Soon: "Arriving soon" };
const STEP_SHORT = ["Processing", "Arriving", "Shipped", "Delivered"];

const RETURN_WINDOW_DAYS = 7;
const ACTIVE_RETURN_STATUSES = ["requested", "approved", "picked_up"];
const CANCELLABLE_STATUSES = ["processing", "shipped", "soon"];

const RETURN_REASONS = [
  "Item defective or doesn't work",
  "Wrong item was sent",
  "Item arrived damaged",
  "Item different from description",
  "No longer needed",
  "Found a better price",
  "Other",
];

const CANCEL_REASONS = [
  "Ordered by mistake",
  "Found a better price elsewhere",
  "Delivery is taking too long",
  "Want to change address / items",
  "No longer needed",
  "Other",
];

const REVIEW_MAX_IMAGES = 6;

const RETURN_STATUS_COPY: Record<
  string,
  { title: string; text: string; color: string; bg: string; icon: IconName }
> = {
  requested: {
    title: "Return requested",
    text: "We have received your request. We will update you once it is reviewed.",
    color: C.amber,
    bg: C.amberSoft,
    icon: "hourglass-outline",
  },
  approved: {
    title: "Return approved",
    text: "Your return has been approved. Please keep the item ready for pickup.",
    color: C.goldDark,
    bg: C.goldSoft,
    icon: "checkmark-circle-outline",
  },
  picked_up: {
    title: "Return in transit",
    text: "Your return is in transit. Your refund will be issued once it is received.",
    color: C.goldDark,
    bg: C.goldSoft,
    icon: "car-outline",
  },
  rejected: {
    title: "Return request rejected",
    text: "Your return request could not be approved for this order.",
    color: C.red,
    bg: C.redSoft,
    icon: "close-circle-outline",
  },
  refunded: {
    title: "Refunded",
    text: "Your return is complete. Your refund has been issued.",
    color: C.green,
    bg: C.greenSoft,
    icon: "cash-outline",
  },
  replaced: {
    title: "Replacement sent",
    text: "Your replacement has been shipped.",
    color: C.green,
    bg: C.greenSoft,
    icon: "swap-horizontal-outline",
  },
};

/* =========================================================
   TYPES
========================================================= */

type Id = string | number;
type IconName = React.ComponentProps<typeof Ionicons>["name"];

interface ImageObject {
  url?: string;
  secure_url?: string;
  path?: string;
  src?: string;
}
type ImageValue = string | ImageObject | null | undefined;

interface OrderProduct {
  id?: Id;
  mainImage?: ImageValue;
  images?: ImageValue[];
  brands?: { name?: string }[];
}

interface OrderItemData {
  id?: Id;
  name?: string;
  image?: ImageValue;
  quantity?: number | string;
  price?: number | string;
  product?: OrderProduct | Id | null;
}

interface ShippingInfo {
  fullName?: string;
  address?: string;
  landmark?: string;
  city?: string;
  state?: string;
  pinCode?: string;
  country?: string;
  phoneNo?: string;
}

interface Order {
  id: Id;
  createdAt?: string;
  paidAt?: string;
  deliveredAt?: string | null;
  cancelledAt?: string | null;
  orderStatus?: string;
  orderItems?: OrderItemData[];
  shippingInfo?: ShippingInfo;
  user?: { name?: string; email?: string; phone?: string };
  paymentInfo?: { method?: string; status?: string; id?: string };
  returnRequest?: { status?: string; [key: string]: any } | null;
  itemsPrice?: number | string;
  shippingPrice?: number | string;
  taxPrice?: number | string;
  totalPrice?: number | string;
  [key: string]: any;
}

/* =========================================================
   HELPERS
========================================================= */

const formatPrice = (value: unknown): string =>
  `₹${Number(value || 0).toLocaleString("en-IN", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;

const normalizeStatus = (status: unknown = ""): string => String(status).trim().toLowerCase();

const toDate = (value?: string | null): Date | null => {
  if (!value) return null;
  const parsed = new Date(value);
  return isValid(parsed) ? parsed : null;
};

const formatDate = (value?: string | null): string => {
  const d = toDate(value);
  return d ? format(d, "d MMM yyyy") : "Not available";
};

const formatDateTime = (value?: string | null): string => {
  const d = toDate(value);
  return d ? format(d, "d MMM yyyy, hh:mm a") : "Not available";
};

const getCurrentStep = (status?: string): number => {
  const map: Record<string, number> = { processing: 0, pending: 0, soon: 1, shipped: 2, delivered: 3 };
  return map[normalizeStatus(status)] ?? 0;
};

const isCancellable = (order?: Order | null): boolean =>
  CANCELLABLE_STATUSES.includes(normalizeStatus(order?.orderStatus));

const isReturnEligible = (order: Order): boolean => {
  if (normalizeStatus(order?.orderStatus) !== "delivered") return false;

  const rrStatus = order?.returnRequest?.status;
  if (rrStatus && [...ACTIVE_RETURN_STATUSES, "refunded", "replaced"].includes(rrStatus)) return false;

  const delivered = toDate(order?.deliveredAt);
  if (!delivered) return false;

  const days = (Date.now() - delivered.getTime()) / (1000 * 60 * 60 * 24);
  return days <= RETURN_WINDOW_DAYS;
};

interface StatusMeta {
  label: string;
  message: string;
  color: string;
  bg: string;
  icon: IconName;
}

const getStatusMeta = (status?: string): StatusMeta => {
  switch (normalizeStatus(status)) {
    case "delivered":
      return { label: "Delivered", message: "Your package has been delivered.", color: C.green, bg: C.greenSoft, icon: "checkmark-circle" };
    case "soon":
      return { label: "Arriving soon", message: "Your package is arriving soon.", color: C.goldDark, bg: C.goldSoft, icon: "bicycle" };
    case "shipped":
      return { label: "Shipped", message: "Your package is on the way.", color: C.goldDark, bg: C.goldSoft, icon: "car-outline" };
    case "cancelled":
      return { label: "Cancelled", message: "This order has been cancelled.", color: C.red, bg: C.redSoft, icon: "close-circle" };
    default:
      return { label: "Processing", message: "We are preparing your order.", color: C.goldDark, bg: C.goldSoft, icon: "time-outline" };
  }
};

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

const getItemProduct = (item?: OrderItemData): OrderProduct | undefined =>
  item && typeof item.product === "object" && item.product ? item.product : undefined;

const getItemProductId = (item?: OrderItemData): Id | "" => {
  if (!item) return "";
  const product = getItemProduct(item);
  if (product?.id != null) return product.id;
  if (item.product != null && typeof item.product !== "object") return item.product;
  return "";
};

const getItemImage = (item?: OrderItemData): string => {
  const product = getItemProduct(item);
  const candidates: ImageValue[] = [item?.image, product?.mainImage, product?.images?.[0]];
  for (const candidate of candidates) {
    const url = pickUrl(candidate);
    if (url) return resolveUrl(url);
  }
  return "";
};

const getErrorMessage = (err: any, fallback: string): string => {
  if (typeof err === "string") return err;
  return err?.response?.data?.message || err?.message || fallback;
};

/* =========================================================
   SCREEN
========================================================= */

export default function OrderDetailScreen() {
  const params = useLocalSearchParams<{ id?: string | string[] }>();
  const id = Array.isArray(params.id) ? params.id[0] : params.id;

  const router = useRouter();
  const dispatch = useDispatch<any>();
  const insets = useSafeAreaInsets();

  const [order, setOrder] = useState<Order | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState("");

  const [invoiceLoading, setInvoiceLoading] = useState(false);
  const [buyAgainLoading, setBuyAgainLoading] = useState(false);
  const [cancellingReturn, setCancellingReturn] = useState(false);

  const [showTracking, setShowTracking] = useState(false);
  const [showCancel, setShowCancel] = useState(false);
  const [showReturn, setShowReturn] = useState(false);
  const [reviewItem, setReviewItem] = useState<OrderItemData | null>(null);

  const fetchOrder = useCallback(
    async (mode: "initial" | "refresh" | "silent" = "initial") => {
      if (!id) return;

      if (mode === "refresh") setRefreshing(true);
      else if (mode === "initial") setLoading(true);
      if (mode !== "silent") setError("");

      try {
        const response = await API.get(`/order/${id}`);
        setOrder(response?.data?.order || null);
      } catch (err: any) {
        if (mode !== "silent") {
          const message = getErrorMessage(err, "Failed to load order details.");
          setError(message);
          Toast.show({ type: "error", text1: message });
        }
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [id]
  );

  useEffect(() => {
    fetchOrder();
  }, [fetchOrder]);

  // Real-time: status / return badalte hi screen update
  useEffect(() => {
    if (!socket || !id) return undefined;

    const getUpdates = (payload: any): any[] => {
      if (Array.isArray(payload)) return payload;
      if (Array.isArray(payload?.orders)) return payload.orders;
      if (payload?.order) return [payload.order];
      if (payload && typeof payload === "object") return [payload];
      return [];
    };

    const statusListener = (payload: any) => {
      const update = getUpdates(payload).find(
        (item) => String(item?.orderId || item?.id || "") === String(id)
      );
      if (!update) return;

      setOrder((current) =>
        current
          ? {
              ...current,
              ...update,
              id: current.id,
              orderStatus: update?.orderStatus || update?.status || current.orderStatus,
            }
          : current
      );
    };

    const returnListener = (payload: any) => {
      if (String(payload?.orderId || "") !== String(id) || !payload?.returnRequest) return;
      setOrder((current) => (current ? { ...current, returnRequest: payload.returnRequest } : current));
    };

    socket.on("orderUpdated", statusListener);
    socket.on("returnStatusUpdated", returnListener);

    return () => {
      socket.off("orderUpdated", statusListener);
      socket.off("returnStatusUpdated", returnListener);
    };
  }, [id]);

  const status = useMemo(() => getStatusMeta(order?.orderStatus), [order?.orderStatus]);
  const orderItems = order?.orderItems || [];
  const normalizedStatus = normalizeStatus(order?.orderStatus);

  /* ----- navigation ----- */

  const goOrders = () => router.navigate(ROUTES.orders as Href);
  const goBack = () => (router.canGoBack() ? router.back() : goOrders());

  const openProduct = (productId: Id | "") => {
    if (productId === "") return;
    router.push(ROUTES.product(productId) as Href);
  };

  /* ----- DOWNLOAD INVOICE ----- */
  const handleInvoice = async () => {
    if (!order?.id || invoiceLoading) return;

    setInvoiceLoading(true);

    try {
      const response = await API.get(`/orders/${order.id}/invoice`, {
        responseType: "arraybuffer",
      });

      const base64 = Buffer.from(response.data).toString("base64");
      const path = `${FileSystem.cacheDirectory}invoice-${order.id}.pdf`;

      await FileSystem.writeAsStringAsync(path, base64, {
        encoding: FileSystem.EncodingType.Base64,
      });

      if (await Sharing.isAvailableAsync()) {
        await Sharing.shareAsync(path, {
          mimeType: "application/pdf",
          dialogTitle: "Invoice",
          UTI: "com.adobe.pdf",
        });
      } else {
        Toast.show({ type: "info", text1: "Invoice downloaded." });
      }
    } catch (err: any) {
      let message = "Failed to download invoice.";

      try {
        const raw = err?.response?.data;
        if (raw) {
          message = JSON.parse(Buffer.from(raw).toString("utf8"))?.message || message;
        }
      } catch {
        // generic message hi rahega
      }

      Toast.show({ type: "error", text1: message });
    } finally {
      setInvoiceLoading(false);
    }
  };

  /* ----- BUY IT AGAIN (poora order cart me) ----- */
  const handleBuyAgain = async () => {
    if (!order?.id || buyAgainLoading) return;

    setBuyAgainLoading(true);

    try {
      const result = await dispatch(buyAgainOrder(order.id)).unwrap();

      const addedCount: number = result?.addedCount || 0;
      const unavailable: Array<{ name: string; reason: string }> = result?.unavailable || [];

      if (addedCount > 0) {
        Toast.show({
          type: "success",
          text1:
            unavailable.length > 0
              ? `${addedCount} item(s) added to cart. ${unavailable.length} unavailable.`
              : `${addedCount} item(s) added to cart.`,
        });
        router.push(ROUTES.cart as Href);
      } else {
        Toast.show({
          type: "error",
          text1: result?.message || "None of the items from this order are available right now.",
        });
      }

      unavailable.forEach((item) =>
        Toast.show({ type: "info", text1: `${item.name}: ${item.reason}` })
      );
    } catch (err: any) {
      Toast.show({ type: "error", text1: getErrorMessage(err, "Failed to process buy again.") });
    } finally {
      setBuyAgainLoading(false);
    }
  };

  /* ----- RETURN / REPLACE ----- */
  const handleSubmitReturn = async ({
    type,
    reason,
    comment,
  }: {
    type: string;
    reason: string;
    comment: string;
  }) => {
    if (!order?.id) return;

    try {
      const response = await API.post(`/orders/${order.id}/return`, { type, reason, comment });
      const updated = response?.data?.order;

      setOrder((current) => (current ? { ...current, returnRequest: updated?.returnRequest } : current));
      Toast.show({
        type: "success",
        text1: type === "replacement" ? "Replacement request submitted." : "Return request submitted.",
      });
      setShowReturn(false);
    } catch (err: any) {
      Toast.show({ type: "error", text1: getErrorMessage(err, "Could not submit your request. Please try again.") });
    }
  };

  const handleCancelReturn = async () => {
    if (!order?.id || cancellingReturn) return;

    setCancellingReturn(true);

    try {
      const response = await API.patch(`/orders/${order.id}/return/cancel`);
      const updated = response?.data?.order;

      setOrder((current) => (current ? { ...current, returnRequest: updated?.returnRequest } : current));
      Toast.show({ type: "success", text1: "Request cancelled." });
    } catch (err: any) {
      Toast.show({ type: "error", text1: getErrorMessage(err, "Could not cancel the request.") });
    } finally {
      setCancellingReturn(false);
    }
  };

  /* ----- CANCEL ORDER ----- */
  const handleCancelOrder = async ({ reason }: { reason: string }) => {
    if (!order?.id) return;

    try {
      const response = await API.patch(`/orders/${order.id}/cancel`, { reason });
      const updated = response?.data?.order;

      setOrder((current) =>
        current
          ? {
              ...current,
              orderStatus: updated?.orderStatus || "Cancelled",
              cancelledAt: updated?.cancelledAt || new Date().toISOString(),
              deliveredAt: null,
            }
          : current
      );

      Toast.show({ type: "success", text1: "Order cancelled successfully." });
      setShowCancel(false);
      fetchOrder("silent");
    } catch (err: any) {
      Toast.show({ type: "error", text1: getErrorMessage(err, "Could not cancel the order. Please try again.") });
    }
  };

  /* ----- render states ----- */

  if (loading) {
    return (
      <View style={styles.root}>
        <StatusBar barStyle="dark-content" backgroundColor="#fff" />
        <TopBar onBack={goBack} topInset={insets.top} />
        <View style={styles.center}>
          <ActivityIndicator size="large" color={C.gold} />
          <Text style={[styles.muted, { marginTop: 12 }]}>Loading your order…</Text>
        </View>
      </View>
    );
  }

  if (error || !order) {
    return (
      <View style={styles.root}>
        <StatusBar barStyle="dark-content" backgroundColor="#fff" />
        <TopBar onBack={goBack} topInset={insets.top} />
        <View style={styles.center}>
          <View style={styles.stateIcon}>
            <Ionicons
              name={error ? "cloud-offline-outline" : "help-circle-outline"}
              size={34}
              color={C.red}
            />
          </View>
          <Text style={styles.stateTitle}>{error ? "Unable to load this order" : "Order not found"}</Text>
          {!!error && <Text style={styles.stateText}>{error}</Text>}
          {!!error && (
            <ActionButton label="Try again" variant="dark" onPress={() => fetchOrder()} style={{ marginTop: 16, minWidth: 180 }} />
          )}
          <ActionButton label="Back to orders" onPress={goOrders} style={{ marginTop: 10, minWidth: 180 }} />
        </View>
      </View>
    );
  }

  const isCancelled = normalizedStatus === "cancelled";
  const isDelivered = normalizedStatus === "delivered";
  const isLive = !isCancelled && !isDelivered;

  const returnStatus = order.returnRequest?.status;
  const returnCopy = returnStatus ? RETURN_STATUS_COPY[returnStatus] : undefined;
  const canTrack = isLive;
  const canCancel = isCancellable(order);
  const canReturn = isReturnEligible(order);
  const shipping = order.shippingInfo;
  const shippingFree = Number(order.shippingPrice || 0) === 0;
  const phone = shipping?.phoneNo || order.user?.phone;

  const totalQty = orderItems.reduce((sum, it) => sum + Number(it?.quantity || 1), 0);
  const orderNo = `#${String(order.id || "").toUpperCase()}`;

  const dateInfo =
    isDelivered && order.deliveredAt
      ? { label: "Delivered on", value: formatDate(order.deliveredAt) }
      : isCancelled && order.cancelledAt
        ? { label: "Cancelled on", value: formatDate(order.cancelledAt) }
        : { label: "Placed on", value: formatDate(order.createdAt) };

  const paymentLabel = order.paymentInfo?.method || order.paymentInfo?.status || "Not available";
  const isCOD = /cash|cod/i.test(`${order.paymentInfo?.method || ""} ${order.paymentInfo?.status || ""}`);
  const payChip: { text: string; color: string; bg: string } = isCOD
    ? isDelivered
      ? { text: "Paid", color: C.green, bg: C.greenSoft }
      : isCancelled
        ? { text: "Not charged", color: C.sub, bg: C.divider }
        : { text: "Pay on delivery", color: C.amber, bg: C.amberSoft }
    : /paid|success|captured|complete/i.test(order.paymentInfo?.status || "")
      ? { text: "Paid", color: C.green, bg: C.greenSoft }
      : { text: order.paymentInfo?.status || "Pending", color: C.amber, bg: C.amberSoft };

  // Sticky bottom bar actions
  const primaryAction = canTrack
    ? { label: "Track package", icon: "navigate-outline" as IconName, onPress: () => setShowTracking(true) }
    : canReturn
      ? { label: "Return or replace", icon: "return-down-back-outline" as IconName, onPress: () => setShowReturn(true) }
      : null;

  const secondaryAction = canCancel
    ? { label: "Cancel order", loading: false, onPress: () => setShowCancel(true) }
    : returnStatus === "requested"
      ? { label: "Cancel return", loading: cancellingReturn, onPress: handleCancelReturn }
      : null;

  const hasBar = !!primaryAction || !!secondaryAction;

  return (
    <View style={styles.root}>
      <StatusBar barStyle="dark-content" backgroundColor="#fff" />
      <TopBar onBack={goBack} topInset={insets.top} subtitle={`Order ${orderNo}`} />

      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{
          padding: 12,
          gap: 12,
          paddingBottom: hasBar ? 16 : insets.bottom + 24,
        }}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => fetchOrder("refresh")}
            tintColor={C.gold}
            colors={[C.gold]}
          />
        }
      >
        {/* ---------- Status ---------- */}
        <View style={styles.panelBox}>
          <View style={styles.statusTop}>
            <View style={styles.statusIcon}>
              <Ionicons name={status.icon} size={24} color={C.gold} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.statusTitle}>{status.label}</Text>
              <Text style={styles.statusText}>{status.message}</Text>
            </View>
          </View>

          {!isCancelled && <StepProgress step={getCurrentStep(order.orderStatus)} />}

          <View style={styles.facts}>
            <Fact label={dateInfo.label} value={dateInfo.value} />
            <Fact label="Quantity" value={String(totalQty)} divider />
            <Fact label="Total" value={formatPrice(order.totalPrice)} divider />
          </View>
        </View>

        {/* ---------- Return / replacement status ---------- */}
        {returnCopy && (
          <View style={[styles.returnCard, { backgroundColor: returnCopy.bg, borderLeftColor: returnCopy.color }]}>
            <Ionicons name={returnCopy.icon} size={22} color={returnCopy.color} />
            <View style={{ flex: 1 }}>
              <Text style={[styles.returnTitle, { color: returnCopy.color }]}>{returnCopy.title}</Text>
              <Text style={styles.returnText}>{returnCopy.text}</Text>
              {!!order.returnRequest?.reason && (
                <Text style={styles.returnText}>Reason: {order.returnRequest.reason}</Text>
              )}
            </View>
          </View>
        )}

        {/* ---------- Items ---------- */}
        <SectionCard
          icon="bag-handle-outline"
          title="Items"
          right={
            <Text style={styles.headMeta}>
              {orderItems.length} {orderItems.length === 1 ? "product" : "products"}
            </Text>
          }
        >
          {orderItems.length > 0 ? (
            orderItems.map((item, index) => (
              <ItemRow
                key={String(item?.id ?? `${getItemProductId(item)}-${index}`)}
                item={item}
                first={index === 0}
                showReview={isDelivered}
                onOpenProduct={() => openProduct(getItemProductId(item))}
                onReview={() => setReviewItem(item)}
              />
            ))
          ) : (
            <Text style={styles.muted}>Product information is unavailable for this order.</Text>
          )}

          {orderItems.length > 0 && (
            <ActionButton
              label={buyAgainLoading ? "Adding to cart…" : "Buy again"}
              icon="refresh-outline"
              variant="gold"
              loading={buyAgainLoading}
              onPress={handleBuyAgain}
              style={{ marginTop: 10 }}
            />
          )}
        </SectionCard>

        {/* ---------- Order summary ---------- */}
        <SectionCard icon="receipt-outline" title="Order summary">
          <View style={styles.table}>
            <KeyValueRow label="Items subtotal" value={formatPrice(order.itemsPrice)} first />
            <KeyValueRow
              label="Shipping"
              value={shippingFree ? "FREE" : formatPrice(order.shippingPrice)}
              valueColor={shippingFree ? C.green : undefined}
            />
            <KeyValueRow label="Tax" value={formatPrice(order.taxPrice)} />
            <View style={styles.totalRow}>
              <Text style={styles.totalLabel}>Grand total</Text>
              <Text style={styles.totalValue}>{formatPrice(order.totalPrice)}</Text>
            </View>
          </View>

          <Pressable
            onPress={handleInvoice}
            disabled={invoiceLoading}
            style={({ pressed }) => [styles.invoiceBtn, pressed && { backgroundColor: C.goldSoft }]}
            accessibilityRole="button"
          >
            {invoiceLoading ? (
              <ActivityIndicator size="small" color={C.goldDark} />
            ) : (
              <Ionicons name="download-outline" size={18} color={C.goldDark} />
            )}
            <Text style={styles.invoiceText}>
              {invoiceLoading ? "Preparing invoice…" : "Download invoice"}
            </Text>
            <Ionicons name="chevron-forward" size={16} color={C.faint} />
          </Pressable>
        </SectionCard>

        {/* ---------- Payment ---------- */}
        <SectionCard
          icon="card-outline"
          title="Payment"
          right={
            <View style={[styles.chip, { backgroundColor: payChip.bg }]}>
              <Text style={[styles.chipText, { color: payChip.color }]}>{payChip.text}</Text>
            </View>
          }
        >
          <View style={styles.table}>
            <KeyValueRow label="Method" value={paymentLabel} first />
            {isCOD && !isDelivered && !isCancelled && (
              <KeyValueRow label="Amount to pay" value={`${formatPrice(order.totalPrice)} at delivery`} />
            )}
            {!isCOD && !!order.paymentInfo?.id && (
              <KeyValueRow label="Transaction ID" value={order.paymentInfo.id} selectable />
            )}
            {!!order.paidAt && !isCOD && <KeyValueRow label="Paid on" value={formatDateTime(order.paidAt)} />}
            {isCOD && isDelivered && !!order.deliveredAt && (
              <KeyValueRow label="Collected on" value={formatDateTime(order.deliveredAt)} />
            )}
          </View>
        </SectionCard>

        {/* ---------- Delivery details ---------- */}
        <SectionCard icon="location-outline" title="Delivery address">
          <AddressLines shipping={shipping} customerName={order.user?.name} />

          {(!!phone || !!order.user?.email) && (
            <View style={styles.contactBox}>
              {!!phone && (
                <View style={styles.contactRow}>
                  <Ionicons name="call-outline" size={16} color={C.goldDark} />
                  <Text style={styles.contactText}>{phone}</Text>
                </View>
              )}
              {!!order.user?.email && (
                <View style={styles.contactRow}>
                  <Ionicons name="mail-outline" size={16} color={C.goldDark} />
                  <Text style={styles.contactText} numberOfLines={1}>
                    {order.user.email}
                  </Text>
                </View>
              )}
            </View>
          )}
        </SectionCard>

        <ActionButton label="Back to your orders" icon="arrow-back" onPress={goOrders} />
      </ScrollView>

      {/* ---------- Bottom action bar ---------- */}
      {hasBar && (
        <View style={[styles.bar, { paddingBottom: Math.max(insets.bottom, 12) }]}>
          {secondaryAction && (
            <ActionButton
              label={secondaryAction.label}
              variant="dangerOutline"
              loading={secondaryAction.loading}
              onPress={secondaryAction.onPress}
              style={{ flex: 1 }}
            />
          )}
          {primaryAction && (
            <ActionButton
              label={primaryAction.label}
              icon={primaryAction.icon}
              variant="dark"
              onPress={primaryAction.onPress}
              style={{ flex: secondaryAction ? 1.4 : 1 }}
            />
          )}
        </View>
      )}

      {showTracking && <TrackingModal order={order} onClose={() => setShowTracking(false)} />}

      {showCancel && (
        <CancelOrderModal
          order={order}
          onClose={() => setShowCancel(false)}
          onSubmit={handleCancelOrder}
        />
      )}

      {showReturn && (
        <ReturnModal
          order={order}
          onClose={() => setShowReturn(false)}
          onSubmit={handleSubmitReturn}
        />
      )}

      {reviewItem && <WriteReviewModal item={reviewItem} onClose={() => setReviewItem(null)} />}
    </View>
  );
}

/* =========================================================
   TOP BAR + ITEM ROW
========================================================= */

function TopBar({
  onBack,
  topInset,
  subtitle,
}: {
  onBack: () => void;
  topInset: number;
  subtitle?: string;
}) {
  return (
    <View style={[styles.topBar, { paddingTop: topInset + 8 }]}>
      <Pressable
        onPress={onBack}
        hitSlop={10}
        style={({ pressed }) => [styles.backBtn, pressed && { backgroundColor: C.goldSoft }]}
        accessibilityRole="button"
        accessibilityLabel="Go back"
      >
        <Ionicons name="arrow-back" size={20} color={C.black} />
      </Pressable>
      <View style={{ flex: 1 }}>
        <Text style={styles.topTitle}>Order details</Text>
        {!!subtitle && <Text style={styles.topSub}>{subtitle}</Text>}
      </View>
    </View>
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
        <Ionicons name="image-outline" size={22} color={C.faint} />
      )}
    </View>
  );
}

function ItemRow({
  item,
  first,
  showReview,
  onOpenProduct,
  onReview,
}: {
  item: OrderItemData;
  first: boolean;
  showReview: boolean;
  onOpenProduct: () => void;
  onReview: () => void;
}) {
  const quantity = Number(item?.quantity || 1);
  const price = Number(item?.price || 0);
  const brand = getItemProduct(item)?.brands?.[0]?.name;

  return (
    <View style={[styles.itemRow, !first && styles.itemRowBorder]}>
      <Pressable
        onPress={onOpenProduct}
        style={({ pressed }) => [styles.itemTop, pressed && { opacity: 0.85 }]}
        accessibilityRole="button"
      >
        <ProductThumb uri={getItemImage(item)} />

        <View style={{ flex: 1, minWidth: 0 }}>
          {!!brand && <Text style={styles.itemBrand}>{brand}</Text>}
          <Text style={styles.itemName} numberOfLines={2}>
            {item?.name || "Product"}
          </Text>
          <Text style={styles.itemUnit}>
            Qty {quantity} × {formatPrice(price)}
          </Text>
          <Text style={styles.itemTotal}>{formatPrice(price * quantity)}</Text>
        </View>

        <Ionicons name="chevron-forward" size={18} color={C.faint} />
      </Pressable>

      {showReview && (
        <ActionButton label="Write a review" icon="star-outline" onPress={onReview} style={{ marginTop: 8 }} />
      )}
    </View>
  );
}

/* =========================================================
   SMALL UI PIECES
========================================================= */

function SectionCard({
  icon,
  title,
  children,
  right,
}: {
  icon: IconName;
  title: string;
  children: React.ReactNode;
  right?: React.ReactNode;
}) {
  return (
    <View style={styles.panelBox}>
      <View style={styles.cardHead}>
        <View style={styles.headIcon}>
          <Ionicons name={icon} size={15} color={C.gold} />
        </View>
        <Text style={styles.secTitle}>{title}</Text>
        {right}
      </View>
      <View style={styles.cardBody}>{children}</View>
    </View>
  );
}

function Fact({ label, value, divider }: { label: string; value: string; divider?: boolean }) {
  return (
    <View style={[styles.fact, divider && styles.factDivider]}>
      <Text style={styles.factLabel}>{label}</Text>
      <Text style={styles.factValue} numberOfLines={1} adjustsFontSizeToFit>
        {value}
      </Text>
    </View>
  );
}

function ActionButton({
  label,
  onPress,
  variant = "outline",
  icon,
  loading,
  disabled,
  style,
}: {
  label: string;
  onPress: () => void;
  variant?: "outline" | "gold" | "dark" | "danger" | "dangerOutline";
  icon?: IconName;
  loading?: boolean;
  disabled?: boolean;
  style?: any;
}) {
  const off = loading || disabled;

  const look = {
    outline: { box: styles.btnOutline, text: C.ink },
    gold: { box: styles.btnGold, text: C.goldDark },
    dark: { box: styles.btnDark, text: "#fff" },
    danger: { box: styles.btnDanger, text: "#fff" },
    dangerOutline: { box: styles.btnDangerOutline, text: C.red },
  }[variant];

  return (
    <Pressable
      onPress={onPress}
      disabled={off}
      accessibilityRole="button"
      style={({ pressed }) => [styles.btn, look.box, off && { opacity: 0.55 }, pressed && { opacity: 0.85 }, style]}
    >
      {loading ? (
        <ActivityIndicator size="small" color={look.text} />
      ) : icon ? (
        <Ionicons name={icon} size={17} color={variant === "dark" ? C.gold : look.text} />
      ) : null}
      <Text style={[styles.btnText, { color: look.text }]} numberOfLines={1}>
        {label}
      </Text>
    </Pressable>
  );
}

function KeyValueRow({
  label,
  value,
  valueColor,
  selectable,
  first,
}: {
  label: string;
  value: string;
  valueColor?: string;
  selectable?: boolean;
  first?: boolean;
}) {
  return (
    <View style={[styles.kvRow, !first && styles.kvRowBorder]}>
      <Text style={styles.kvLabel}>{label}</Text>
      <Text style={[styles.kvValue, !!valueColor && { color: valueColor }]} selectable={selectable}>
        {value}
      </Text>
    </View>
  );
}

function AddressLines({ shipping, customerName }: { shipping?: ShippingInfo; customerName?: string }) {
  if (!shipping) return <Text style={styles.muted}>Shipping address is unavailable.</Text>;

  const lines = [
    shipping.fullName || customerName,
    shipping.address,
    shipping.landmark,
    [shipping.city, shipping.state].filter(Boolean).join(", ") + (shipping.pinCode ? ` ${shipping.pinCode}` : ""),
    shipping.country === "IN" || !shipping.country ? "India" : shipping.country,
  ].filter((line) => !!line && String(line).trim());

  return (
    <View style={{ gap: 2 }}>
      {lines.map((line, index) => (
        <Text key={`${line}-${index}`} style={[styles.plain, index === 0 && styles.addrName]}>
          {line}
        </Text>
      ))}
    </View>
  );
}

function StepProgress({ step }: { step: number }) {
  const total = STATUS_STEPS.length;
  const v = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    Animated.timing(v, {
      toValue: (step + 1) / total,
      duration: 700,
      delay: 150,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: false,
    }).start();
  }, [step, total, v]);

  return (
    <View style={styles.stWrap}>
      <View style={styles.stTrack}>
        <Animated.View
          style={[
            styles.stFill,
            { width: v.interpolate({ inputRange: [0, 1], outputRange: ["0%", "100%"] }) },
          ]}
        />
      </View>

      <View style={styles.stRow}>
        {STEP_SHORT.map((label, index) => {
          const reached = index <= step;
          return (
            <View key={label} style={styles.stCol}>
              <Ionicons
                name={reached ? "checkbox" : "square-outline"}
                size={15}
                color={reached ? C.gold : C.faint}
              />
              <Text style={[styles.stLabel, reached && styles.stLabelOn]} numberOfLines={1}>
                {label}
              </Text>
            </View>
          );
        })}
      </View>
    </View>
  );
}

function SelectList({
  options,
  value,
  onChange,
}: {
  options: string[];
  value: string;
  onChange: (value: string) => void;
}) {
  return (
    <View style={styles.table}>
      {options.map((option, index) => {
        const active = option === value;
        return (
          <Pressable
            key={option}
            onPress={() => onChange(option)}
            style={[styles.selectRow, index > 0 && styles.kvRowBorder, active && { backgroundColor: C.goldSoft }]}
            accessibilityRole="radio"
            accessibilityState={{ selected: active }}
          >
            <View style={[styles.check, active && styles.checkOn]}>
              {active && <Ionicons name="checkmark" size={13} color="#fff" />}
            </View>
            <Text style={[styles.selectText, active && { fontWeight: "700", color: C.goldDark }]}>{option}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

/* =========================================================
   MODALS
========================================================= */

function ModalShell({
  title,
  onClose,
  disabled,
  children,
}: {
  title: string;
  onClose: () => void;
  disabled?: boolean;
  children: React.ReactNode;
}) {
  const insets = useSafeAreaInsets();

  return (
    <Modal
      visible
      transparent
      animationType="slide"
      statusBarTranslucent
      onRequestClose={disabled ? undefined : onClose}
    >
      <KeyboardAvoidingView style={styles.backdrop} behavior="padding">
        <View
          style={[
            styles.modalFrame,
            { paddingTop: insets.top + 10, paddingBottom: Math.max(insets.bottom, 10) },
          ]}
        >
          <Pressable style={StyleSheet.absoluteFill} onPress={disabled ? undefined : onClose} />
          <View style={styles.sheet}>
            <View style={styles.sheetHeader}>
              <Text style={styles.sheetTitle}>{title}</Text>
              <Pressable
                onPress={onClose}
                disabled={disabled}
                hitSlop={10}
                accessibilityLabel="Close"
                style={styles.sheetClose}
              >
                <Ionicons name="close" size={18} color="#fff" />
              </Pressable>
            </View>
            <ScrollView
              keyboardShouldPersistTaps="handled"
              showsVerticalScrollIndicator={false}
              style={{ flexShrink: 1 }}
              contentContainerStyle={{ padding: 16 }}
            >
              {children}
            </ScrollView>
          </View>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

function TrackingModal({ order, onClose }: { order: Order; onClose: () => void }) {
  const currentStep = getCurrentStep(order?.orderStatus);
  const delivered = normalizeStatus(order?.orderStatus) === "delivered";

  return (
    <ModalShell title="Track your package" onClose={onClose}>
      <Text style={styles.muted}>Order # {String(order?.id || "").toUpperCase()}</Text>

      <View style={{ marginTop: 16 }}>
        {STATUS_STEPS.map((step, index) => {
          const complete = index <= currentStep;
          const current = index === currentStep && !delivered;
          const isLast = index === STATUS_STEPS.length - 1;

          return (
            <View key={step} style={{ flexDirection: "row", gap: 14 }}>
              <View style={{ alignItems: "center" }}>
                <View style={[styles.stepDot, complete && styles.stepDotDone, current && styles.stepDotCurrent]}>
                  {complete ? (
                    <Ionicons name="checkmark" size={14} color={current ? C.gold : "#fff"} />
                  ) : (
                    <Text style={styles.stepDotText}>{index + 1}</Text>
                  )}
                </View>
                {!isLast && (
                  <View style={[styles.stepLine, { backgroundColor: index < currentStep ? C.gold : C.divider }]} />
                )}
              </View>

              <View style={{ flex: 1, paddingBottom: isLast ? 0 : 20 }}>
                <Text style={[styles.stepName, !complete && { color: C.faint }]}>
                  {STEP_LABEL[step] || step}
                </Text>
                <Text style={[styles.muted, current && { color: C.goldDark, fontWeight: "700" }]}>
                  {current ? "Current status" : complete ? "Completed" : "Pending"}
                </Text>
              </View>
            </View>
          );
        })}
      </View>

      <Text style={styles.fieldLabel}>Delivery address</Text>
      <View style={styles.addrBox}>
        <AddressLines shipping={order?.shippingInfo} customerName={order?.user?.name} />
      </View>
    </ModalShell>
  );
}

function CancelOrderModal({
  order,
  onClose,
  onSubmit,
}: {
  order: Order;
  onClose: () => void;
  onSubmit: (data: { reason: string }) => Promise<void>;
}) {
  const [reason, setReason] = useState("");
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async () => {
    if (!reason) {
      Toast.show({ type: "error", text1: "Please select a reason." });
      return;
    }

    setSubmitting(true);
    try {
      await onSubmit({ reason });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <ModalShell title="Cancel this order?" onClose={onClose} disabled={submitting}>
      <Text style={styles.muted}>Order # {String(order?.id || "").toUpperCase()}</Text>

      <View style={styles.warnBox}>
        <Ionicons name="warning-outline" size={18} color={C.amber} />
        <Text style={styles.warnText}>
          Cancelling is permanent and cannot be undone. Items will go back to stock.
        </Text>
      </View>

      <Text style={styles.fieldLabel}>Reason for cancellation</Text>
      <SelectList options={CANCEL_REASONS} value={reason} onChange={setReason} />

      <View style={styles.modalActions}>
        <ActionButton label="Keep order" onPress={onClose} disabled={submitting} style={{ flex: 1 }} />
        <ActionButton
          label={submitting ? "Cancelling…" : "Yes, cancel"}
          variant="danger"
          loading={submitting}
          onPress={handleSubmit}
          style={{ flex: 1 }}
        />
      </View>
    </ModalShell>
  );
}

function ReturnModal({
  order,
  onClose,
  onSubmit,
}: {
  order: Order;
  onClose: () => void;
  onSubmit: (data: { type: string; reason: string; comment: string }) => Promise<void>;
}) {
  const [type, setType] = useState<"return" | "replacement">("return");
  const [reason, setReason] = useState("");
  const [comment, setComment] = useState("");
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async () => {
    if (!reason) {
      Toast.show({ type: "error", text1: "Please select a reason." });
      return;
    }

    setSubmitting(true);
    try {
      await onSubmit({ type, reason, comment });
    } finally {
      setSubmitting(false);
    }
  };

  const typeOptions: { value: "return" | "replacement"; label: string; icon: IconName }[] = [
    { value: "return", label: "Return for refund", icon: "cash-outline" },
    { value: "replacement", label: "Replace item", icon: "swap-horizontal-outline" },
  ];

  return (
    <ModalShell title="Return or replace items" onClose={onClose} disabled={submitting}>
      <Text style={styles.muted}>Order # {String(order?.id || "").toUpperCase()}</Text>

      <Text style={styles.fieldLabel}>What would you like?</Text>
      <View style={{ flexDirection: "row", gap: 10 }}>
        {typeOptions.map((opt) => {
          const active = type === opt.value;
          return (
            <Pressable
              key={opt.value}
              onPress={() => setType(opt.value)}
              style={[styles.typeBox, active && styles.typeBoxActive]}
            >
              <Ionicons name={opt.icon} size={20} color={active ? C.gold : C.sub} />
              <Text style={[styles.typeText, active && { color: "#fff", fontWeight: "700" }]}>{opt.label}</Text>
            </Pressable>
          );
        })}
      </View>

      <Text style={styles.fieldLabel}>Reason</Text>
      <SelectList options={RETURN_REASONS} value={reason} onChange={setReason} />

      <Text style={styles.fieldLabel}>Additional details (optional)</Text>
      <TextInput
        value={comment}
        onChangeText={setComment}
        multiline
        numberOfLines={3}
        maxLength={500}
        placeholder="Tell us more..."
        placeholderTextColor={C.faint}
        selectionColor={C.gold}
        style={[styles.input, styles.textarea]}
        textAlignVertical="top"
      />

      <View style={styles.modalActions}>
        <ActionButton label="Cancel" onPress={onClose} disabled={submitting} style={{ flex: 1 }} />
        <ActionButton
          label={submitting ? "Submitting…" : "Submit request"}
          variant="dark"
          loading={submitting}
          onPress={handleSubmit}
          style={{ flex: 2 }}
        />
      </View>
    </ModalShell>
  );
}

function WriteReviewModal({ item, onClose }: { item: OrderItemData; onClose: () => void }) {
  const productId = getItemProductId(item);

  const [rating, setRating] = useState(0);
  const [title, setTitle] = useState("");
  const [comment, setComment] = useState("");
  const [images, setImages] = useState<{ uri: string; name: string; type: string }[]>([]);
  const [submitting, setSubmitting] = useState(false);

  const pickImages = async () => {
    const remaining = REVIEW_MAX_IMAGES - images.length;
    if (remaining <= 0) {
      Toast.show({ type: "error", text1: `You can attach up to ${REVIEW_MAX_IMAGES} photos` });
      return;
    }

    const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!permission.granted) {
      Toast.show({ type: "error", text1: "Photo permission is required to attach images." });
      return;
    }

    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ["images"],
      allowsMultipleSelection: true,
      selectionLimit: remaining,
      quality: 0.8,
    });

    if (result.canceled) return;

    const picked = result.assets.slice(0, remaining).map((asset, i) => ({
      uri: asset.uri,
      name: asset.fileName || `review-${Date.now()}-${i}.jpg`,
      type: asset.mimeType || "image/jpeg",
    }));

    setImages((prev) => [...prev, ...picked]);
  };

  const handleSubmit = async () => {
    if (productId === "") {
      Toast.show({ type: "error", text1: "This product can't be reviewed right now." });
      return;
    }
    if (!rating) {
      Toast.show({ type: "error", text1: "Please select a star rating." });
      return;
    }
    if (comment.trim().length < 10) {
      Toast.show({ type: "error", text1: "Please write at least 10 characters." });
      return;
    }

    setSubmitting(true);

    try {
      const { data } = await submitReview({
        productId: String(productId),
        rating,
        title: title.trim(),
        comment: comment.trim(),
        imageFiles: images,
      });

      if (data?.success) {
        Toast.show({ type: "success", text1: "Review submitted successfully." });
        onClose();
      } else {
        Toast.show({ type: "error", text1: data?.message || "Failed to submit review." });
      }
    } catch (err: any) {
      Toast.show({ type: "error", text1: getErrorMessage(err, "Failed to submit review.") });
    } finally {
      setSubmitting(false);
    }
  };

  const ratingLabels = ["", "Poor", "Fair", "Good", "Very good", "Excellent"];

  return (
    <ModalShell title="Write a product review" onClose={onClose} disabled={submitting}>
      <View style={styles.itemTop}>
        <ProductThumb uri={getItemImage(item)} size={60} />
        <Text style={[styles.itemName, { flex: 1 }]} numberOfLines={3}>
          {item?.name || "Product"}
        </Text>
      </View>

      <Text style={styles.fieldLabel}>Your rating</Text>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
        {[1, 2, 3, 4, 5].map((star) => (
          <Pressable key={star} onPress={() => setRating(star)} hitSlop={4}>
            <Ionicons
              name={rating >= star ? "star" : "star-outline"}
              size={34}
              color={rating >= star ? "#f5b50a" : "#d9d6cc"}
            />
          </Pressable>
        ))}
        {!!rating && <Text style={styles.ratingText}>{ratingLabels[rating]}</Text>}
      </View>

      <Text style={styles.fieldLabel}>Review title (optional)</Text>
      <TextInput
        value={title}
        onChangeText={setTitle}
        maxLength={100}
        placeholder="Sum up your review in a few words"
        placeholderTextColor={C.faint}
        selectionColor={C.gold}
        style={styles.input}
      />

      <View style={styles.reviewLabelRow}>
        <Text style={styles.fieldLabel}>Your review</Text>
        <Text style={[styles.muted, { marginBottom: 8 }]}>{comment.length}/500</Text>
      </View>
      <TextInput
        value={comment}
        onChangeText={setComment}
        maxLength={500}
        multiline
        numberOfLines={4}
        placeholder="What did you like or dislike about this product?"
        placeholderTextColor={C.faint}
        selectionColor={C.gold}
        style={[styles.input, styles.textarea, { minHeight: 100 }]}
        textAlignVertical="top"
      />

      <Text style={styles.fieldLabel}>Add photos (optional)</Text>
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 10 }}>
        {images.map((img, index) => (
          <View key={`${img.uri}-${index}`} style={styles.reviewThumb}>
            <Image source={{ uri: img.uri }} style={{ width: "100%", height: "100%" }} />
            <Pressable
              onPress={() => setImages((prev) => prev.filter((_, i) => i !== index))}
              style={styles.reviewThumbRemove}
            >
              <Ionicons name="close" size={13} color="#fff" />
            </Pressable>
          </View>
        ))}

        {images.length < REVIEW_MAX_IMAGES && (
          <Pressable onPress={pickImages} style={styles.addPhoto}>
            <Ionicons name="camera-outline" size={22} color={C.goldDark} />
            <Text style={styles.addPhotoText}>Add</Text>
          </Pressable>
        )}
      </View>

      <View style={styles.modalActions}>
        <ActionButton label="Cancel" onPress={onClose} disabled={submitting} style={{ flex: 1 }} />
        <ActionButton
          label={submitting ? "Submitting…" : "Submit review"}
          variant="dark"
          loading={submitting}
          onPress={handleSubmit}
          style={{ flex: 2 }}
        />
      </View>
    </ModalShell>
  );
}

/* =========================================================
   STYLES
========================================================= */

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: C.bg },
  center: { flex: 1, alignItems: "center", justifyContent: "center", padding: 24 },
  plain: { fontSize: 14, lineHeight: 21, color: C.ink },
  muted: { fontSize: 13, lineHeight: 19, color: C.sub },
  addrName: { fontSize: 15, fontWeight: "800", marginBottom: 2 },

  /* top bar */
  topBar: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingHorizontal: 12,
    paddingBottom: 10,
    backgroundColor: "#fff",
    borderBottomWidth: 1,
    borderBottomColor: C.border,
  },
  backBtn: {
    width: 40,
    height: 40,
    borderRadius: R,
    borderWidth: 1,
    borderColor: C.border,
    alignItems: "center",
    justifyContent: "center",
  },
  topTitle: { fontSize: 18, fontWeight: "800", color: C.ink },
  topSub: { marginTop: 1, fontSize: 12, color: C.sub },

  /* panels */
  panelBox: { backgroundColor: C.card, borderRadius: R, borderWidth: 1, borderColor: C.border },
  cardHead: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    padding: 12,
    borderBottomWidth: 1,
    borderBottomColor: C.divider,
  },
  headIcon: {
    width: 26,
    height: 26,
    borderRadius: R,
    backgroundColor: C.black,
    alignItems: "center",
    justifyContent: "center",
  },
  secTitle: {
    flex: 1,
    fontSize: 13,
    fontWeight: "800",
    color: C.ink,
    textTransform: "uppercase",
    letterSpacing: 0.8,
  },
  headMeta: { fontSize: 12, fontWeight: "600", color: C.sub },
  cardBody: { padding: 12 },
  chip: { paddingHorizontal: 8, paddingVertical: 3, borderRadius: R },
  chipText: { fontSize: 11, fontWeight: "800" },

  /* status */
  statusTop: { flexDirection: "row", alignItems: "center", gap: 12, padding: 14, backgroundColor: C.black },
  statusIcon: {
    width: 46,
    height: 46,
    borderRadius: R,
    borderWidth: 1,
    borderColor: C.gold,
    alignItems: "center",
    justifyContent: "center",
  },
  statusTitle: { fontSize: 18, fontWeight: "800", color: "#fff" },
  statusText: { marginTop: 2, fontSize: 12.5, color: "#bdb7a8" },
  facts: { flexDirection: "row", borderTopWidth: 1, borderTopColor: C.divider },
  fact: { flex: 1, paddingHorizontal: 10, paddingVertical: 10 },
  factDivider: { borderLeftWidth: 1, borderLeftColor: C.divider },
  factLabel: {
    fontSize: 10,
    fontWeight: "800",
    color: C.faint,
    textTransform: "uppercase",
    letterSpacing: 0.6,
  },
  factValue: { marginTop: 3, fontSize: 13.5, fontWeight: "800", color: C.ink },

  /* progress */
  stWrap: { padding: 12 },
  stTrack: { height: 6, borderRadius: R, backgroundColor: C.divider, overflow: "hidden" },
  stFill: { height: "100%", backgroundColor: C.gold },
  stRow: { flexDirection: "row", marginTop: 10 },
  stCol: { flex: 1, alignItems: "center", gap: 4 },
  stLabel: { fontSize: 11, fontWeight: "500", color: C.faint },
  stLabelOn: { color: C.ink, fontWeight: "800" },

  /* return status */
  returnCard: {
    flexDirection: "row",
    gap: 10,
    padding: 12,
    borderRadius: R,
    borderLeftWidth: 4,
  },
  returnTitle: { fontSize: 14.5, fontWeight: "800" },
  returnText: { marginTop: 3, fontSize: 12.5, lineHeight: 18, color: C.sub },

  /* item rows */
  itemRow: { paddingVertical: 4 },
  itemRowBorder: { marginTop: 8, paddingTop: 12, borderTopWidth: 1, borderTopColor: C.divider },
  itemTop: { flexDirection: "row", alignItems: "center", gap: 12 },
  thumb: {
    alignItems: "center",
    justifyContent: "center",
    padding: 4,
    borderRadius: R,
    borderWidth: 1,
    borderColor: C.border,
    backgroundColor: C.panel,
  },
  thumbImg: { width: "100%", height: "100%" },
  itemBrand: { fontSize: 11, fontWeight: "700", color: C.goldDark, marginBottom: 1 },
  itemName: { fontSize: 14.5, fontWeight: "700", lineHeight: 20, color: C.ink },
  itemUnit: { marginTop: 2, fontSize: 12.5, color: C.sub },
  itemTotal: { marginTop: 4, fontSize: 15, fontWeight: "800", color: C.ink },

  /* buttons */
  btn: {
    minHeight: 48,
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: R,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
  },
  btnOutline: { backgroundColor: "#fff", borderWidth: 1, borderColor: C.black },
  btnGold: { backgroundColor: C.goldSoft, borderWidth: 1, borderColor: C.gold },
  btnDark: { backgroundColor: C.black },
  btnDanger: { backgroundColor: C.red },
  btnDangerOutline: { backgroundColor: "#fff", borderWidth: 1, borderColor: C.red },
  btnText: { fontSize: 14, fontWeight: "800" },

  /* tables */
  table: { borderRadius: R, borderWidth: 1, borderColor: C.border },
  kvRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 16,
    paddingHorizontal: 12,
    paddingVertical: 11,
  },
  kvRowBorder: { borderTopWidth: 1, borderTopColor: C.divider },
  kvLabel: { fontSize: 13.5, color: C.sub },
  kvValue: { flexShrink: 1, fontSize: 13.5, fontWeight: "700", color: C.ink, textAlign: "right" },
  totalRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    padding: 12,
    backgroundColor: C.black,
  },
  totalLabel: { fontSize: 14, fontWeight: "800", color: "#fff" },
  totalValue: { fontSize: 19, fontWeight: "800", color: C.gold },
  invoiceBtn: {
    marginTop: 10,
    height: 46,
    paddingHorizontal: 12,
    borderRadius: R,
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    borderWidth: 1,
    borderStyle: "dashed",
    borderColor: C.gold,
  },
  invoiceText: { flex: 1, fontSize: 13.5, fontWeight: "800", color: C.goldDark },

  /* contact */
  contactBox: { marginTop: 12, paddingTop: 10, gap: 8, borderTopWidth: 1, borderTopColor: C.divider },
  contactRow: { flexDirection: "row", alignItems: "center", gap: 10 },
  contactText: { flex: 1, fontSize: 14, color: C.ink },

  /* bottom bar */
  bar: {
    flexDirection: "row",
    gap: 10,
    paddingHorizontal: 12,
    paddingTop: 10,
    backgroundColor: "#fff",
    borderTopWidth: 1,
    borderTopColor: C.border,
    elevation: 8,
  },

  /* error */
  stateIcon: {
    width: 72,
    height: 72,
    borderRadius: R,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: C.redSoft,
  },
  stateTitle: { marginTop: 14, fontSize: 18, fontWeight: "800", color: C.ink, textAlign: "center" },
  stateText: { marginTop: 6, fontSize: 14, color: C.sub, textAlign: "center" },

  /* modals */
  backdrop: { flex: 1, backgroundColor: "rgba(17,17,17,0.65)" },
  modalFrame: { flex: 1, justifyContent: "flex-end", paddingHorizontal: 10 },
  sheet: {
    flexShrink: 1,
    backgroundColor: "#fff",
    borderRadius: R,
    borderWidth: 1,
    borderColor: C.gold,
    overflow: "hidden",
  },
  sheetHeader: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingHorizontal: 16,
    paddingVertical: 12,
    backgroundColor: C.black,
  },
  sheetTitle: { flex: 1, fontSize: 16, fontWeight: "800", color: "#fff" },
  sheetClose: {
    width: 32,
    height: 32,
    borderRadius: R,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "#2a2a2a",
  },
  fieldLabel: { marginTop: 18, marginBottom: 8, fontSize: 14, fontWeight: "800", color: C.ink },
  modalActions: { flexDirection: "row", gap: 10, marginTop: 22 },
  addrBox: { padding: 12, borderRadius: R, borderWidth: 1, borderColor: C.border, backgroundColor: C.panel },

  input: {
    minHeight: 48,
    borderRadius: R,
    borderWidth: 1,
    borderColor: C.border,
    paddingHorizontal: 12,
    fontSize: 15,
    color: C.ink,
    backgroundColor: C.panel,
  },
  textarea: { minHeight: 84, paddingTop: 12, paddingBottom: 12 },
  ratingText: { marginLeft: 10, fontSize: 14, fontWeight: "800", color: C.goldDark },

  selectRow: { flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 12, paddingVertical: 12 },
  selectText: { flex: 1, fontSize: 14, color: C.ink },
  check: {
    width: 20,
    height: 20,
    borderRadius: R,
    borderWidth: 1.5,
    borderColor: "#c9c5b8",
    alignItems: "center",
    justifyContent: "center",
  },
  checkOn: { backgroundColor: C.gold, borderColor: C.gold },

  typeBox: {
    flex: 1,
    alignItems: "center",
    gap: 6,
    paddingVertical: 14,
    paddingHorizontal: 8,
    borderRadius: R,
    borderWidth: 1,
    borderColor: C.border,
    backgroundColor: "#fff",
  },
  typeBoxActive: { borderColor: C.black, backgroundColor: C.black },
  typeText: { fontSize: 13, color: C.sub, textAlign: "center" },

  warnBox: {
    marginTop: 14,
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 10,
    padding: 12,
    borderRadius: R,
    borderLeftWidth: 4,
    borderLeftColor: C.amber,
    backgroundColor: C.amberSoft,
  },
  warnText: { flex: 1, fontSize: 13, lineHeight: 19, color: "#92400e" },

  /* tracking steps */
  stepDot: {
    width: 28,
    height: 28,
    borderRadius: R,
    borderWidth: 1.5,
    borderColor: "#d9d6cc",
    backgroundColor: "#fff",
    alignItems: "center",
    justifyContent: "center",
  },
  stepDotDone: { backgroundColor: C.gold, borderColor: C.gold },
  stepDotCurrent: { backgroundColor: C.black, borderColor: C.black },
  stepDotText: { fontSize: 12, fontWeight: "700", color: C.faint },
  stepLine: { width: 2, flex: 1, minHeight: 24, marginVertical: 2 },
  stepName: { fontSize: 15, fontWeight: "800", color: C.ink },

  /* review */
  reviewLabelRow: { flexDirection: "row", justifyContent: "space-between", alignItems: "flex-end" },
  reviewThumb: { width: 68, height: 68, borderRadius: R, overflow: "hidden" },
  reviewThumbRemove: {
    position: "absolute",
    top: 0,
    right: 0,
    width: 22,
    height: 22,
    backgroundColor: "rgba(17,17,17,0.75)",
    alignItems: "center",
    justifyContent: "center",
  },
  addPhoto: {
    width: 68,
    height: 68,
    borderRadius: R,
    borderWidth: 1,
    borderStyle: "dashed",
    borderColor: C.gold,
    backgroundColor: C.goldSoft,
    alignItems: "center",
    justifyContent: "center",
    gap: 2,
  },
  addPhotoText: { fontSize: 10, fontWeight: "700", color: C.goldDark },
});