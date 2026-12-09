// src/app/(app)/(tabs)/orders.tsx
// "My Orders": order list (year ke hisaab se group), CHAI-WAN logo theme (navy + gold on cream).
// Card layout: left me image panel, right me title + date / return status.
// Koi action button nahi — card dabate hi Order details screen khulti hai,
// jahan buy again / review / invoice / track / cancel / return sab milta hai.
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  FlatList,
  Image,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { useRouter, type Href } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { format, isValid } from "date-fns";
import Toast from "react-native-toast-message";

import API from "../../../utils/axiosInstance"; // path apne project ke hisaab se adjust karo
import socket from "../../../utils/socket";

/* ─────────────────────────────────────────────────────────────
 * CONFIG
 * ───────────────────────────────────────────────────────────── */

// .env: EXPO_PUBLIC_API_URL=https://ecomapi.disgenservices.in/api/v1
const API_URL = (process.env.EXPO_PUBLIC_API_URL ?? "").replace(/\/+$/, "");
// Images server root se aati hain (/api/v1 ke bina)
const IMAGE_BASE = API_URL.replace(/\/api\/v1$/, "");

// Order details screen: src/app/(app)/order/[id].tsx  ->  /order/<id>
const orderDetailsRoute = (id: string | number) => `/order/${id}`;

const PAGE_SIZE = 10;

/* CHAI-WAN logo palette: navy wordmark + gold emblem on warm cream */
const C = {
  bg: "#faf8f3",
  card: "#ffffff",
  ink: "#0b1b33", // logo navy
  navy: "#0b1b33",
  sub: "#5b6475",
  faint: "#98a0ad",
  border: "#e9e5da",
  divider: "#f1eee5",
  panel: "#faf8f3", // image ke peeche cream panel
  gold: "#c99a2e",
  goldSoft: "#fbf4e3",
  goldLine: "#ead8a4",
  goldDark: "#7a5a08",
  red: "#c0392b",
};

/* ─────────────────────────────────────────────────────────────
 * TYPES
 * ───────────────────────────────────────────────────────────── */
interface OrderItem {
  name?: string;
  productName?: string;
  image?: any;
  thumbnail?: { url?: string };
  quantity?: number;
  productId?: string;
  product?: any;
}

interface Order {
  id: string;
  createdAt?: string;
  orderStatus?: string;
  deliveredAt?: string | null;
  cancelledAt?: string | null;
  orderItems?: OrderItem[];
  items?: OrderItem[];
  products?: OrderItem[];
  returnRequest?: { status?: string } | null;
  totalPrice?: number | string;
  [key: string]: any;
}

type Row =
  | { type: "year"; key: string; year: string }
  | { type: "order"; key: string; order: Order };

type Filter = "all" | "active" | "delivered" | "cancelled";

const FILTERS: { key: Filter; label: string }[] = [
  { key: "all", label: "All" },
  { key: "active", label: "In progress" },
  { key: "delivered", label: "Delivered" },
  { key: "cancelled", label: "Cancelled" },
];

/* ─────────────────────────────────────────────────────────────
 * HELPERS
 * ───────────────────────────────────────────────────────────── */
const normalizeStatus = (status: unknown = ""): string =>
  String(status ?? "").trim().toLowerCase();

const matchesFilter = (order: Order, filter: Filter): boolean => {
  if (filter === "all") return true;
  const s = normalizeStatus(order?.orderStatus);
  if (filter === "delivered") return s === "delivered";
  if (filter === "cancelled") return s === "cancelled";
  return s !== "delivered" && s !== "cancelled";
};

const getSafeDate = (value: unknown): Date | null => {
  if (!value) return null;
  const parsed = new Date(value as string);
  return isValid(parsed) ? parsed : null;
};

const formatDate = (value: unknown): string => {
  const d = getSafeDate(value);
  return d ? format(d, "d MMMM yyyy") : "Date unavailable";
};

const getYear = (value: unknown): string => {
  const d = getSafeDate(value);
  return d ? String(d.getFullYear()) : "Older";
};

const getOrderItems = (order?: Order | null): OrderItem[] =>
  order?.orderItems || order?.items || order?.products || [];

const getItemName = (item?: OrderItem): string =>
  item?.name || item?.productName || item?.product?.productName || "Product";

// Relative path ko IMAGE_BASE ke saath full URL banao
const resolveUrl = (raw: string): string => {
  const value = raw.trim().replace(/\\/g, "/").replace(/ /g, "%20");
  if (!value) return "";
  if (/^(https?:|data:)/i.test(value)) return value;
  return `${IMAGE_BASE}${value.startsWith("/") ? "" : "/"}${value}`;
};

const getProductImage = (item?: OrderItem): string | null => {
  const image =
    item?.image ||
    item?.product?.mainImage ||
    item?.product?.images?.[0]?.url ||
    item?.product?.images?.[0] ||
    item?.thumbnail?.url;

  if (!image) return null;

  let url: string | null = null;
  if (typeof image === "object") {
    url = image?.url || image?.secure_url || image?.path || image?.src || null;
  } else if (typeof image === "string") {
    url = image;
  }

  return url ? resolveUrl(url) || null : null;
};

const appendUnique = (prev: Order[], next: Order[]) => {
  const seen = new Set(prev.map((o) => String(o.id)));
  return [...prev, ...next.filter((o) => !seen.has(String(o.id)))];
};

// Return/refund ho to card me product name ki jagah ye title + description
const RETURN_COPY: Record<string, { title: string; text: string }> = {
  requested: {
    title: "Return requested",
    text: "We have received your request. We will update you once it is reviewed.",
  },
  approved: {
    title: "Return approved",
    text: "Your return has been approved. Please keep the item ready for pickup.",
  },
  picked_up: {
    title: "Return in transit",
    text: "Your return is in transit. Your refund will be issued once it is received.",
  },
  rejected: {
    title: "Return request rejected",
    text: "Your return request could not be approved for this order.",
  },
  refunded: {
    title: "Refunded",
    text: "Your return is complete. Your refund has been issued.",
  },
  replaced: {
    title: "Replacement sent",
    text: "Your replacement has been shipped.",
  },
};

/* ─────────────────────────────────────────────────────────────
 * ORDER CARD
 * ───────────────────────────────────────────────────────────── */

// Wide banner / lambi image ho to "cover" (chhoti dikhne se bachne ke liye),
// normal product image ho to "contain".
const Thumb = ({ uri }: { uri: string | null }) => {
  const [failed, setFailed] = useState(false);
  const [fit, setFit] = useState<"contain" | "cover">("contain");

  useEffect(() => {
    setFailed(false);
    setFit("contain");
    if (!uri) return undefined;

    let cancelled = false;
    Image.getSize(
      uri,
      (w, h) => {
        if (cancelled || !w || !h) return;
        const ratio = w / h;
        setFit(ratio > 1.5 || ratio < 0.65 ? "cover" : "contain");
      },
      () => {
        /* size na mile to contain hi rahega */
      }
    );
    return () => {
      cancelled = true;
    };
  }, [uri]);

  return (
    <View style={styles.thumbPanel}>
      {uri && !failed ? (
        <Image
          source={{ uri }}
          style={fit === "cover" ? styles.thumbCover : styles.thumbImg}
          resizeMode={fit}
          onError={() => setFailed(true)}
        />
      ) : (
        <Ionicons name="image-outline" size={28} color={C.faint} />
      )}
    </View>
  );
};

const OrderCard = React.memo(function OrderCard({
  order,
  onPress,
}: {
  order: Order;
  onPress: () => void;
}) {
  const first = getOrderItems(order)[0];
  const status = normalizeStatus(order?.orderStatus);
  const returnStatus = order?.returnRequest?.status;
  const returnCopy = returnStatus ? RETURN_COPY[returnStatus] : undefined;

  let dateLine = `Ordered on ${formatDate(order?.createdAt)}`;
  if (status === "delivered" && order?.deliveredAt) {
    dateLine = `Delivered on ${formatDate(order.deliveredAt)}`;
  } else if (status === "cancelled" && order?.cancelledAt) {
    dateLine = `Cancelled on ${formatDate(order.cancelledAt)}`;
  }

  const title = returnCopy ? returnCopy.title : getItemName(first);
  const subtitle = returnCopy ? returnCopy.text : dateLine;

  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={`${getItemName(first)}. ${title}. ${subtitle}`}
      style={({ pressed }) => [styles.card, pressed && { opacity: 0.9 }]}
    >
      <Thumb uri={getProductImage(first)} />

      <View style={styles.cardBody}>
        <Text style={styles.cardTitle} numberOfLines={1}>
          {title}
        </Text>
        <Text style={styles.cardSub}>{subtitle}</Text>
      </View>
    </Pressable>
  );
});

/* ─────────────────────────────────────────────────────────────
 * SCREEN
 * ───────────────────────────────────────────────────────────── */
export default function PurchaseHistoryScreen() {
  const router = useRouter();

  const [orders, setOrders] = useState<Order[]>([]);
  const [pages, setPages] = useState(1);
  const [totalOrders, setTotalOrders] = useState(0);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState("");
  const [filter, setFilter] = useState<Filter>("all");

  const pageRef = useRef(1);
  const loadingMoreRef = useRef(false);
  // "more" fail hone par filter ke auto-load ko loop me jaane se roko
  const autoLoadFailedRef = useRef(false);

  const fetchPage = useCallback(async (pageNum: number, mode: "initial" | "refresh" | "more") => {
    if (mode === "more") {
      if (loadingMoreRef.current) return;
      loadingMoreRef.current = true;
      setLoadingMore(true);
    } else if (mode === "refresh") {
      setRefreshing(true);
    } else {
      setLoading(true);
    }
    if (mode !== "more") {
      setError("");
      autoLoadFailedRef.current = false;
    }

    try {
      const response = await API.get("/orders/me", {
        params: { status: "all", year: "all", sort: "newest", page: pageNum, limit: PAGE_SIZE },
      });

      const data = response?.data || {};
      const list: Order[] = Array.isArray(data.orders) ? data.orders : [];

      pageRef.current = pageNum;
      setPages(Number(data?.pagination?.pages || 1));
      if (data?.pagination?.total !== undefined) {
        setTotalOrders(Number(data.pagination.total) || 0);
      }
      setOrders((prev) => (mode === "more" ? appendUnique(prev, list) : list));
    } catch (err: any) {
      const message =
        err?.response?.data?.message || "Failed to fetch your orders. Please try again.";
      if (mode === "more") {
        autoLoadFailedRef.current = true;
        Toast.show({ type: "error", text1: message });
      } else {
        setError(message);
      }
    } finally {
      setLoading(false);
      setRefreshing(false);
      setLoadingMore(false);
      loadingMoreRef.current = false;
    }
  }, []);

  useEffect(() => {
    fetchPage(1, "initial");
  }, [fetchPage]);

  // Real-time: status / return badalte hi list apne aap update
  useEffect(() => {
    if (!socket) return undefined;

    const getUpdates = (payload: any): any[] => {
      if (Array.isArray(payload)) return payload;
      if (Array.isArray(payload?.orders)) return payload.orders;
      if (payload?.order) return [payload.order];
      if (payload && typeof payload === "object") return [payload];
      return [];
    };

    const statusListener = (payload: any) => {
      const updates = getUpdates(payload);
      if (!updates.length) return;

      const map = new Map<string, any>(
        updates
          .map((u) => [String(u?.orderId || u?.id || ""), u] as [string, any])
          .filter(([key]) => key)
      );

      setOrders((current) =>
        current.map((order) => {
          const update = map.get(String(order.id));
          if (!update) return order;
          return {
            ...order,
            ...update,
            id: order.id,
            orderStatus: update?.orderStatus || update?.status || order.orderStatus,
          };
        })
      );
    };

    const returnListener = (payload: any) => {
      const orderId = String(payload?.orderId || "");
      if (!orderId || !payload?.returnRequest) return;
      setOrders((current) =>
        current.map((order) =>
          String(order.id) === orderId ? { ...order, returnRequest: payload.returnRequest } : order
        )
      );
    };

    socket.on("orderUpdated", statusListener);
    socket.on("returnStatusUpdated", returnListener);

    return () => {
      socket.off("orderUpdated", statusListener);
      socket.off("returnStatusUpdated", returnListener);
    };
  }, []);

  // Filter client-side (sirf load hue orders par)
  const filteredOrders = useMemo(
    () => orders.filter((order) => matchesFilter(order, filter)),
    [orders, filter]
  );

  // Filter lagane par list chhoti reh jaye to agle pages khud load karo
  useEffect(() => {
    if (filter === "all") return;
    if (loading || refreshing || loadingMore || autoLoadFailedRef.current) return;
    if (filteredOrders.length < 5 && pageRef.current < pages) {
      fetchPage(pageRef.current + 1, "more");
    }
  }, [filter, filteredOrders.length, pages, loading, refreshing, loadingMore, fetchPage]);

  // Year ke hisaab se rows: [2026, card, card, 2025, card ...]
  const rows = useMemo<Row[]>(() => {
    const out: Row[] = [];
    let lastYear = "";
    filteredOrders.forEach((order) => {
      const year = getYear(order.createdAt);
      if (year !== lastYear) {
        out.push({ type: "year", key: `year-${year}-${order.id}`, year });
        lastYear = year;
      }
      out.push({ type: "order", key: `order-${order.id}`, order });
    });
    return out;
  }, [filteredOrders]);

  const handleEndReached = useCallback(() => {
    if (loading || refreshing || loadingMoreRef.current) return;
    if (pageRef.current >= pages) return;
    fetchPage(pageRef.current + 1, "more");
  }, [fetchPage, loading, refreshing, pages]);

  const countLabel = Math.max(totalOrders, orders.length);

  const Heading = (
    <View>
      <View style={styles.header}>
        <View style={{ flex: 1 }}>
          <View style={styles.titleWrap}>
            <View style={styles.accentBar} />
            <Text style={styles.pageTitle}>My Orders</Text>
          </View>
          <Text style={styles.pageSub}>Track, return or reorder your favourites</Text>
        </View>

        {orders.length > 0 && (
          <View style={styles.countPill}>
            <Ionicons name="bag-handle-outline" size={14} color={C.goldDark} />
            <Text style={styles.countText}>
              {countLabel} {countLabel === 1 ? "order" : "orders"}
            </Text>
          </View>
        )}
      </View>

      {orders.length > 0 && (
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.chipRow}
          style={styles.chipScroll}
        >
          {FILTERS.map(({ key, label }) => {
            const active = filter === key;
            return (
              <Pressable
                key={key}
                onPress={() => setFilter(key)}
                accessibilityRole="button"
                accessibilityState={{ selected: active }}
                style={[styles.chip, active && styles.chipActive]}
              >
                <Text style={[styles.chipText, active && styles.chipTextActive]}>{label}</Text>
              </Pressable>
            );
          })}
        </ScrollView>
      )}
    </View>
  );

  /* ---------- first load ---------- */
  if (loading && !orders.length) {
    return (
      <View style={styles.screen}>
        {Heading}
        <View style={styles.center}>
          <ActivityIndicator size="large" color={C.gold} />
        </View>
      </View>
    );
  }

  /* ---------- error (no data) ---------- */
  if (error && !orders.length) {
    return (
      <View style={styles.screen}>
        {Heading}
        <View style={styles.center}>
          <View style={styles.stateIcon}>
            <Ionicons name="cloud-offline-outline" size={34} color={C.red} />
          </View>
          <Text style={styles.stateTitle}>Unable to load your orders</Text>
          <Text style={styles.stateText}>{error}</Text>
          <Pressable
            onPress={() => fetchPage(1, "initial")}
            style={({ pressed }) => [styles.primaryBtn, pressed && { opacity: 0.85 }]}
          >
            <Ionicons name="refresh" size={16} color={C.gold} />
            <Text style={styles.primaryBtnText}>Try again</Text>
          </Pressable>
        </View>
      </View>
    );
  }

  const filterLabel = FILTERS.find((f) => f.key === filter)?.label.toLowerCase() || "";
  const filteredEmpty = orders.length > 0; // orders hain, par is filter me nahi

  return (
    <View style={styles.screen}>
      <FlatList
        data={rows}
        keyExtractor={(row) => row.key}
        showsVerticalScrollIndicator={false}
        contentContainerStyle={styles.listContent}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => fetchPage(1, "refresh")}
            tintColor={C.gold}
            colors={[C.gold]}
          />
        }
        onEndReached={handleEndReached}
        onEndReachedThreshold={0.5}
        ListHeaderComponent={Heading}
        ListEmptyComponent={
          filteredEmpty ? (
            <View style={styles.center}>
              {loadingMore ? (
                <ActivityIndicator color={C.gold} />
              ) : (
                <>
                  <View style={[styles.stateIcon, { backgroundColor: C.goldSoft }]}>
                    <Ionicons name="funnel-outline" size={32} color={C.gold} />
                  </View>
                  <Text style={styles.stateTitle}>No {filterLabel} orders</Text>
                  <Text style={styles.stateText}>Try a different filter to see your other orders.</Text>
                  <Pressable
                    onPress={() => setFilter("all")}
                    style={({ pressed }) => [styles.primaryBtn, pressed && { opacity: 0.85 }]}
                  >
                    <Text style={styles.primaryBtnText}>Show all orders</Text>
                  </Pressable>
                </>
              )}
            </View>
          ) : (
            <View style={styles.center}>
              <View style={[styles.stateIcon, { backgroundColor: C.goldSoft }]}>
                <Ionicons name="cube-outline" size={36} color={C.gold} />
              </View>
              <Text style={styles.stateTitle}>You have not placed any orders yet</Text>
              <Text style={styles.stateText}>Browse products and place your first order.</Text>
              <Pressable
                onPress={() => router.push("/(app)/(tabs)/shop" as Href)}
                style={({ pressed }) => [styles.primaryBtn, pressed && { opacity: 0.85 }]}
              >
                <Ionicons name="compass-outline" size={16} color={C.gold} />
                <Text style={styles.primaryBtnText}>Start shopping</Text>
              </Pressable>
            </View>
          )
        }
        ListFooterComponent={
          loadingMore && rows.length > 0 ? (
            <ActivityIndicator style={{ marginVertical: 18 }} color={C.gold} />
          ) : (
            <View style={{ height: 24 }} />
          )
        }
        renderItem={({ item: row }) =>
          row.type === "year" ? (
            <View style={styles.yearRow}>
              <Text style={styles.yearText}>{row.year}</Text>
              <View style={styles.yearLine} />
            </View>
          ) : (
            <OrderCard
              order={row.order}
              onPress={() => router.push(orderDetailsRoute(row.order.id) as Href)}
            />
          )
        }
      />
    </View>
  );
}

/* ─────────────────────────────────────────────────────────────
 * STYLES
 * ───────────────────────────────────────────────────────────── */
const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: C.bg },
  // neeche "View cart" floating bar + tab bar ke liye extra jagah
  listContent: { paddingHorizontal: 14, paddingBottom: 150, flexGrow: 1 },
  center: { alignItems: "center", justifyContent: "center", paddingVertical: 48, paddingHorizontal: 24, gap: 10 },

  /* header */
  header: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingHorizontal: 6,
    paddingTop: 18,
    paddingBottom: 12,
  },
  titleWrap: { flexDirection: "row", alignItems: "center", gap: 10 },
  accentBar: { width: 5, height: 28, borderRadius: 3, backgroundColor: C.gold },
  pageTitle: { fontSize: 28, fontWeight: "800", color: C.ink, letterSpacing: -0.5 },
  pageSub: { marginTop: 4, marginLeft: 15, fontSize: 13, color: C.sub },
  countPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    paddingHorizontal: 11,
    height: 32,
    borderRadius: 16,
    backgroundColor: C.goldSoft,
    borderWidth: 1,
    borderColor: C.goldLine,
  },
  countText: { fontSize: 12.5, fontWeight: "800", color: C.goldDark },

  /* filter chips */
  chipScroll: { flexGrow: 0, marginBottom: 14 },
  chipRow: { paddingHorizontal: 6, gap: 8 },
  chip: {
    height: 36,
    paddingHorizontal: 16,
    borderRadius: 18,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: C.card,
    borderWidth: 1,
    borderColor: C.border,
  },
  chipActive: { backgroundColor: C.navy, borderColor: C.navy },
  chipText: { fontSize: 13, fontWeight: "700", color: C.sub },
  chipTextActive: { color: "#fff" },

  /* year divider */
  yearRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingHorizontal: 6,
    paddingTop: 4,
    paddingBottom: 14,
  },
  yearText: { fontSize: 15, fontWeight: "800", letterSpacing: 0.4, color: C.goldDark },
  yearLine: { flex: 1, height: 1, backgroundColor: C.goldLine },

  /* card: [ image panel | title + subtitle ] */
  card: {
    flexDirection: "row",
    minHeight: 92,
    marginBottom: 10,
    borderWidth: 1,
    borderColor: C.border,
    borderRadius: 14,
    backgroundColor: C.card,
    overflow: "hidden",
  },
  // card ki poori height tak stretch hota hai
  thumbPanel: {
    width: 90,
    alignSelf: "stretch",
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: C.panel,
  },
  // absolute: image ka apna size card ki height na badhaye
  thumbImg: { position: "absolute", top: 8, left: 8, right: 8, bottom: 8 },
  thumbCover: { position: "absolute", top: 0, left: 0, right: 0, bottom: 0 },
  cardBody: {
    flex: 1,
    minWidth: 0,
    justifyContent: "center",
    paddingHorizontal: 10,
    paddingVertical: 14,
    gap: 3,
  },
  cardTitle: { fontSize: 15.5, fontWeight: "700", lineHeight: 21, color: C.ink },
  cardSub: { fontSize: 13.5, lineHeight: 19, color: C.sub },

  /* states */
  stateIcon: {
    width: 76,
    height: 76,
    borderRadius: 38,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "#fdeeee",
  },
  stateTitle: { marginTop: 6, fontSize: 18, fontWeight: "800", color: C.ink, textAlign: "center" },
  stateText: { fontSize: 14, lineHeight: 20, color: C.sub, textAlign: "center" },
  primaryBtn: {
    marginTop: 10,
    minWidth: 170,
    height: 46,
    paddingHorizontal: 22,
    borderRadius: 23,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    backgroundColor: C.navy,
  },
  primaryBtnText: { fontSize: 14, fontWeight: "700", color: "#fff" },
});