import { memo, useEffect, useMemo, useRef } from "react";
import { Animated, Easing, Image, Pressable, StyleSheet, Text, View } from "react-native";
import { useSelector } from "react-redux";
import { router, usePathname, type Href } from "expo-router";
import { ChevronRight } from "lucide-react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

const API_URL = (process.env.EXPO_PUBLIC_API_URL ?? "").replace(/\/+$/, "");
const IMAGE_BASE = API_URL.replace(/\/api\/v1$/, "");

const CART_ROUTE = "/(app)/(tabs)/cart";

const pickUrl = (v: any): string =>
  !v ? "" : typeof v === "string" ? v : v.url || v.secure_url || v.path || v.src || "";

const resolveUrl = (raw: string): string => {
  const value = raw.trim().replace(/\\/g, "/").replace(/ /g, "%20");
  if (!value) return "";
  if (/^(https?:|data:)/i.test(value)) return value;
  return `${IMAGE_BASE}${value.startsWith("/") ? "" : "/"}${value}`;
};

const productImage = (p: any): string => {
  const list = [p?.thumbnail, p?.thumbnailUrl, p?.mainImage, p?.images?.[0], p?.thumbnails?.[0], p?.image];
  for (const c of list) {
    const u = pickUrl(c);
    if (u) return resolveUrl(u);
  }
  return "";
};

type Props = {
  /**
   * Tab bar ki height (insets ke saath). Tab layout me lagao to wahi do.
   * Bina tab bar wali screen (jaise wishlist) me 0 / na do.
   */
  bottomOffset?: number;
};

function FloatingCartBar({ bottomOffset = 0 }: Props) {
  const insets = useSafeAreaInsets();
  const pathname = usePathname();
  const items: any[] = useSelector((s: any) => s.cart?.cart?.items) ?? [];

  // Total quantity (5 products me se ek ko 6 kiya to count bhi badhega)
  const count = useMemo(
    () =>
      items.reduce(
        (total, item) => total + Number(item?.quantity ?? item?.qty ?? 1),
        0,
      ),
    [items],
  );
  const hasItems = items.length > 0;

  // Cart / checkout screen par bar ki zaroorat nahi
  const hiddenHere = /\/(cart|shipping)$/.test(pathname || "");
  const visible = hasItems && !hiddenHere;

  const anim = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    Animated.timing(anim, {
      toValue: visible ? 1 : 0,
      duration: 260,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: true,
    }).start();
  }, [visible, anim]);

  const thumbs = useMemo(
    () => items.slice(-3).reverse().map((i) => productImage(i.product)),
    [items],
  );

  if (!visible && (anim as any)._value === 0) return null;

  return (
    <Animated.View
      pointerEvents={visible ? "box-none" : "none"}
      style={[
        styles.wrap,
        {
          bottom: bottomOffset > 0 ? bottomOffset + 12 : Math.max(12, insets.bottom) + 12,
          opacity: anim,
          transform: [{ translateY: anim.interpolate({ inputRange: [0, 1], outputRange: [40, 0] }) }],
        },
      ]}
    >
      <Pressable
        onPress={() => router.push(CART_ROUTE as Href)}
        accessibilityRole="button"
        accessibilityLabel="View cart"
        style={({ pressed }) => [styles.bar, pressed && { opacity: 0.92 }]}
      >
        <View style={styles.thumbs}>
          {thumbs.map((uri, i) => (
            <View key={i} style={[styles.thumb, { marginLeft: i === 0 ? 0 : -14, zIndex: 10 - i }]}>
              {!!uri && <Image source={{ uri }} style={styles.thumbImg} resizeMode="contain" />}
            </View>
          ))}
        </View>

        <View style={styles.textCol}>
          <Text style={styles.title}>View cart</Text>
          <Text style={styles.sub}>
            {count} {count === 1 ? "item" : "items"}
          </Text>
        </View>

        <View style={styles.arrow}>
          <ChevronRight size={20} color="#fff" strokeWidth={2.6} />
        </View>
      </Pressable>
    </Animated.View>
  );
}

export default memo(FloatingCartBar);

const styles = StyleSheet.create({
  wrap: { position: "absolute", left: 0, right: 0, alignItems: "center" },
  bar: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingVertical: 8,
    paddingLeft: 8,
    paddingRight: 10,
    minWidth: 250,
    borderRadius: 999,
    backgroundColor: "#b8860b", // logo gold
    elevation: 10,
    shadowColor: "#0b1b33",
    shadowOpacity: 0.25,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 4 },
  },
  thumbs: { flexDirection: "row", alignItems: "center" },
  thumb: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: "#fff",
    borderWidth: 2,
    borderColor: "#b8860b",
    overflow: "hidden",
    alignItems: "center",
    justifyContent: "center",
  },
  thumbImg: { width: "100%", height: "100%" },
  textCol: { flex: 1 },
  title: { fontSize: 16, fontWeight: "800", color: "#fff" },
  sub: { fontSize: 12, fontWeight: "600", color: "rgba(255,255,255,0.9)" },
  arrow: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: "rgba(11,27,51,0.35)",
    alignItems: "center",
    justifyContent: "center",
  },
});