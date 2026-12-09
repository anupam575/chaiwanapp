import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Animated,
  Image,
  Pressable,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
} from "react-native";
import { useRouter, type Href } from "expo-router";
import { ArrowRight, LayoutGrid, ShoppingBasket } from "lucide-react-native";

import API from "@/utils/axiosInstance";
import { useCategory } from "@/context/CategoryContext";

/* =========================================================
   CONFIG
========================================================= */

// .env: EXPO_PUBLIC_API_URL=https://.../api/v1
// Images server root se aati hain, isliye /api/v1 hata dete hain
const API_BASE = (process.env.EXPO_PUBLIC_API_URL ?? "")
  .replace(/\/+$/, "")
  .replace(/\/api\/v1$/, "");

// "View All": saari categories ke products wala page (Shop tab)
const ALL_PRODUCTS_ROUTE = "/(app)/(tabs)/shop";

/* THEME: CHAI-WAN logo colors (Navy + Gold) */
const C = {
  gold: "#c99a2e",
  goldDark: "#a67c1a",
  goldSoft: "#fbf4e3",
  goldLine: "#ead8a4",
  ink: "#0b1b33",
  muted: "#6b7280",
  skel: "#eceef1",
};

const COLUMNS = 3;
const GAP = 12;
const SIDE_PADDING = 16;
const SKELETON_COUNT = 6;

/* =========================================================
   TYPES
========================================================= */

type ImageValue =
  | string
  | { url?: string; secure_url?: string; path?: string; src?: string }
  | null
  | undefined;

interface Category {
  id?: string | number;
  slug?: string;
  name?: string;
  label?: string;
  title?: string;
  href?: string;
  thumbnailUrl?: string;
  thumbnail?: ImageValue;
  catgryUrl?: string;
  image?: ImageValue;
  productCount?: number;
  _count?: { products?: number };
}

interface CategoriesResponse {
  categories?: Category[];
}

/* =========================================================
   HELPERS
========================================================= */

function getImageUrl(category: Category): string {
  const raw: ImageValue =
    category?.thumbnailUrl ||
    (typeof category?.thumbnail === "object" && category.thumbnail
      ? category.thumbnail.url ||
        category.thumbnail.secure_url ||
        category.thumbnail.path
      : undefined) ||
    category?.thumbnail ||
    category?.catgryUrl ||
    (typeof category?.image === "object" && category.image
      ? category.image.url || category.image.secure_url || category.image.path
      : undefined) ||
    category?.image;

  const value =
    typeof raw === "string"
      ? raw
      : raw?.url || raw?.secure_url || raw?.path || raw?.src || "";

  if (!value || typeof value !== "string") return "";
  if (/^(https?:|data:|blob:)/i.test(value)) return value;
  return `${API_BASE}${value.startsWith("/") ? "" : "/"}${value}`;
}

function getProductCount(category: Category): number {
  return Number(category?._count?.products ?? category?.productCount ?? 0) || 0;
}

function getName(category: Category): string {
  return (category.label || category.name || category.title || "") as string;
}

/* =========================================================
   PRESS FEEDBACK
========================================================= */

function ScalePressable({
  children,
  onPress,
  accessibilityLabel,
  selected,
  style,
}: {
  children: React.ReactNode;
  onPress: () => void;
  accessibilityLabel?: string;
  selected?: boolean;
  style?: object;
}) {
  const scale = useRef(new Animated.Value(1)).current;
  const to = (value: number) =>
    Animated.spring(scale, {
      toValue: value,
      speed: 40,
      bounciness: 6,
      useNativeDriver: true,
    }).start();

  return (
    <Pressable
      onPress={onPress}
      style={style}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      accessibilityState={selected === undefined ? undefined : { selected }}
      onPressIn={() => to(0.96)}
      onPressOut={() => to(1)}
    >
      <Animated.View style={{ transform: [{ scale }] }}>{children}</Animated.View>
    </Pressable>
  );
}

/* =========================================================
   CATEGORY TILE (grid cell)
========================================================= */

const CategoryTile = React.memo(function CategoryTile({
  category,
  width,
  active,
  onPress,
}: {
  category: Category;
  width: number;
  active: boolean;
  onPress: (category: Category) => void;
}) {
  const [imageFailed, setImageFailed] = useState(false);
  const name = getName(category);
  const imageUrl = imageFailed ? "" : getImageUrl(category);
  const count = getProductCount(category);

  return (
    <ScalePressable
      style={{ width }}
      onPress={() => onPress(category)}
      selected={active}
      accessibilityLabel={`${name}, ${count} products`}
    >
      <View style={[styles.imageCard, { width, height: width * 1.08 }, active && styles.imageCardActive]}>
        {imageUrl ? (
          <Image
            source={{ uri: imageUrl }}
            onError={() => setImageFailed(true)}
            resizeMode="cover"
            style={styles.tileImage}
          />
        ) : (
          <LayoutGrid size={26} color={C.gold} strokeWidth={1.6} />
        )}

        <View style={[styles.countBadge, active && styles.countBadgeActive]}>
          <Text style={[styles.countText, active && styles.countTextActive]}>
            {count} {count === 1 ? "item" : "items"}
          </Text>
        </View>
      </View>

      <Text style={[styles.tileName, active && styles.tileNameActive]} numberOfLines={1}>
        {name}
      </Text>
      <View style={[styles.activeBar, active && styles.activeBarOn]} />
    </ScalePressable>
  );
});

/* =========================================================
   SKELETON
========================================================= */

function SkeletonTile({ width, pulse }: { width: number; pulse: Animated.Value }) {
  return (
    <Animated.View style={{ width, opacity: pulse }}>
      <View style={[styles.skelImage, { width, height: width * 1.08 }]} />
      <View style={styles.skelLine} />
    </Animated.View>
  );
}

/* =========================================================
   MAIN COMPONENT
========================================================= */

export default function HomeCategories() {
  const router = useRouter();
  const { slug, setSlug } = useCategory();
  const { width: screenWidth } = useWindowDimensions();

  const [tree, setTree] = useState<Category[]>([]);
  const [loading, setLoading] = useState(true);

  const pulse = useRef(new Animated.Value(0.55)).current;

  // 3 equal columns, exact fit (no horizontal scroll)
  const tileWidth = Math.floor(
    (screenWidth - SIDE_PADDING * 2 - GAP * (COLUMNS - 1)) / COLUMNS,
  );

  const selectCategory = useCallback(
    (category: Category) => {
      if (!category?.slug) return;
      setSlug(category.slug);
    },
    [setSlug],
  );

  const openAllProducts = useCallback(() => {
    setSlug(null);
    router.push(ALL_PRODUCTS_ROUTE as Href);
  }, [router, setSlug]);

  useEffect(() => {
    let active = true;

    API.get<CategoriesResponse>("/category/all?categoryType=parent&limit=all")
      .then(({ data }) => {
        const parents = Array.isArray(data?.categories) ? data.categories : [];
        if (active) setTree(parents);
      })
      .catch((error: unknown) => {
        console.error("Failed to load home categories:", error);
        if (active) setTree([]);
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, []);

  // Skeleton pulse
  useEffect(() => {
    if (!loading) return undefined;

    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(pulse, { toValue: 1, duration: 800, useNativeDriver: true }),
        Animated.timing(pulse, { toValue: 0.55, duration: 800, useNativeDriver: true }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [loading, pulse]);

  // De-duplicate and drop entries without a display name
  const categories = useMemo(() => {
    const seen = new Set<string>();
    return tree.filter((category) => {
      const key = String(
        category?.id || category?.slug || category?.name || category?.label,
      );
      if (seen.has(key)) return false;
      seen.add(key);
      return Boolean(category?.name || category?.label || category?.title);
    });
  }, [tree]);

  if (!loading && categories.length === 0) return null;

  return (
    <View style={styles.section}>
      <View style={styles.head}>
        <View style={styles.titleRow}>
          <View style={styles.titleIcon}>
            <ShoppingBasket size={20} color={C.gold} strokeWidth={2} />
          </View>
          <View style={styles.titleTextWrap}>
            <Text style={styles.title} numberOfLines={1}>
              Shop by Category
            </Text>
            <Text style={styles.subtitle} numberOfLines={1}>
              Fresh picks, sorted for you
            </Text>
          </View>
        </View>

        <Pressable
          onPress={openAllProducts}
          android_ripple={{ color: "rgba(201,154,46,0.18)" }}
          accessibilityRole="button"
          accessibilityLabel="View all products"
          style={styles.viewAll}
        >
          <Text style={styles.viewAllText}>View All</Text>
          <ArrowRight size={14} color={C.goldDark} />
        </Pressable>
      </View>

      {/* 3-column grid. Vertical scrolling page ka scroll sambhalta hai */}
      <View style={styles.grid}>
        {loading
          ? Array.from({ length: SKELETON_COUNT }, (_, i) => (
              <SkeletonTile key={i} width={tileWidth} pulse={pulse} />
            ))
          : categories.map((category, index) => (
              <CategoryTile
                key={String(category.id || category.slug || `${getName(category)}-${index}`)}
                category={category}
                width={tileWidth}
                active={!!category.slug && slug === category.slug}
                onPress={selectCategory}
              />
            ))}
      </View>
    </View>
  );
}

/* =========================================================
   STYLES
========================================================= */

const styles = StyleSheet.create({
  section: {
    marginTop: 8,
    paddingTop: 18,
    paddingBottom: 12,
    backgroundColor: "#fff",
  },
  head: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 12,
    paddingHorizontal: SIDE_PADDING,
    marginBottom: 16,
  },
  titleRow: {
    flex: 1,
    minWidth: 0,
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
  },
  titleIcon: {
    height: 42,
    width: 42,
    borderRadius: 14,
    backgroundColor: C.ink,
    alignItems: "center",
    justifyContent: "center",
    shadowColor: C.ink,
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.22,
    shadowRadius: 8,
    elevation: 4,
  },
  titleTextWrap: { flex: 1, minWidth: 0 },
  title: { fontSize: 19, fontWeight: "800", color: C.ink, letterSpacing: -0.3 },
  subtitle: { marginTop: 1, fontSize: 12, color: C.muted },
  viewAll: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    height: 34,
    paddingHorizontal: 13,
    borderRadius: 999,
    backgroundColor: C.goldSoft,
    borderWidth: 1,
    borderColor: C.goldLine,
    overflow: "hidden",
  },
  viewAllText: { fontSize: 12, fontWeight: "800", color: C.goldDark },

  grid: {
    flexDirection: "row",
    flexWrap: "wrap",
    paddingHorizontal: SIDE_PADDING,
    columnGap: GAP,
    rowGap: 14,
  },

  imageCard: {
    borderRadius: 20,
    overflow: "hidden",
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: C.goldSoft,
    borderWidth: 1.5,
    borderColor: C.goldLine,
    shadowColor: C.ink,
    shadowOffset: { width: 0, height: 5 },
    shadowOpacity: 0.1,
    shadowRadius: 9,
    elevation: 3,
  },
  imageCardActive: {
    borderWidth: 2.5,
    borderColor: C.gold,
  },
  tileImage: { height: "100%", width: "100%" },

  countBadge: {
    position: "absolute",
    bottom: 7,
    alignSelf: "center",
    paddingHorizontal: 9,
    paddingVertical: 3,
    borderRadius: 999,
    backgroundColor: "rgba(255,255,255,0.92)",
  },
  countBadgeActive: { backgroundColor: C.ink },
  countText: { fontSize: 10, fontWeight: "800", color: C.goldDark },
  countTextActive: { color: "#fff" },

  tileName: {
    marginTop: 9,
    textAlign: "center",
    fontSize: 13,
    fontWeight: "800",
    color: C.ink,
    paddingHorizontal: 2,
  },
  tileNameActive: { color: C.goldDark },

  activeBar: {
    alignSelf: "center",
    marginTop: 5,
    width: 26,
    height: 3,
    borderRadius: 2,
    backgroundColor: "transparent",
  },
  activeBarOn: { backgroundColor: C.gold },

  /* skeleton */
  skelImage: {
    borderRadius: 20,
    backgroundColor: C.skel,
  },
  skelLine: {
    alignSelf: "center",
    marginTop: 11,
    height: 11,
    width: "65%",
    borderRadius: 6,
    backgroundColor: C.skel,
  },
});