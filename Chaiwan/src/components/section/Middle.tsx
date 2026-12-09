import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  FlatList,
  Image,
  Pressable,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
} from "react-native";

import api from "@/utils/axiosInstance";
import { useCategory } from "@/context/CategoryContext";

/* =========================================================
   CONFIG
========================================================= */

const API_URL = (process.env.EXPO_PUBLIC_API_URL ?? "").replace(/\/+$/, "");
const IMAGE_BASE = API_URL.replace(/\/api\/v1$/i, "");

const AUTO_SLIDE_MS = 4500;
const SLIDE_GAP = 0;

/* THEME: CHAI-WAN logo colors (Navy + Gold) */
const COLORS = {
  green: "#c99a2e", // logo gold
  greenPale: "#fbf4e3",
  navy: "#0b1b33",
  dotIdle: "#d9d4c4",
  white: "#ffffff",
};

/* =========================================================
   TYPES
========================================================= */

interface BannerApi {
  id: string | number;
  position?: string;
  title?: string;
  subtitle?: string;
  description?: string;
  altText?: string;
  buttonText?: string;
  // Admin panel se: category slug ("tea") ya purana link ("/category/tea")
  buttonLink?: string;
  image?: {
    desktop?: string;
    mobile?: string;
  } | null;
}

interface Banner extends BannerApi {
  imageUrl: string;
  slug: string; // buttonLink se nikala hua category slug
}

/* =========================================================
   HELPERS
========================================================= */

const toImageUrl = (path?: string): string => {
  if (!path) return "";
  if (/^(https?:|data:)/i.test(path)) return path;

  return `${IMAGE_BASE}${path.startsWith("/") ? "" : "/"}${path}`;
};

/**
 * buttonLink se category slug nikalta hai. Koi route navigation nahi.
 *   "tea"                     -> "tea"
 *   "/category/tea"           -> "tea"
 *   "/shop?category=dry-fruits" -> "dry-fruits"
 *   "https://site.com/c/tea/" -> "tea"
 */
const toSlug = (link?: string): string => {
  const raw = link?.trim();
  if (!raw) return "";

  // ?category=slug / ?slug=slug
  const query = raw.match(/[?&](?:category|slug)=([^&#]+)/i);
  if (query?.[1]) {
    try {
      return decodeURIComponent(query[1]);
    } catch {
      return query[1];
    }
  }

  const path = raw.split(/[?#]/)[0].replace(/\/+$/, "");
  const last = path.split("/").filter(Boolean).pop() ?? "";

  try {
    return decodeURIComponent(last);
  } catch {
    return last;
  }
};

const trackClick = (id: string | number) => {
  api.patch(`/banner/click/${id}`).catch((error: unknown) => {
    console.error("Failed to track banner click:", error);
  });
};

/* =========================================================
   COMPONENT
========================================================= */

export default function Middle() {
  // Same as HomeCategories: active category CategoryContext ke slug se set hoti hai
  const { setSlug } = useCategory();
  const { width: screenWidth } = useWindowDimensions();

  // Full-bleed banner: screen ki full width
  const slideWidth = screenWidth;
  const slideHeight = Math.max(170, Math.min(slideWidth * 0.48, 230));
  const snapInterval = slideWidth + SLIDE_GAP;

  const listRef = useRef<FlatList<Banner>>(null);
  const draggingRef = useRef(false);

  const [banners, setBanners] = useState<Banner[]>([]);
  const [loading, setLoading] = useState(true);
  const [index, setIndex] = useState(0);
  const [resumeKey, setResumeKey] = useState(0);

  useEffect(() => {
    let cancelled = false;

    api
      .get("/banner/all", {
        params: { position: "home_layout" },
      })
      .then((response: any) => {
        const data = response?.data;
        const rawBanners = Array.isArray(data)
          ? data
          : data?.banners ?? data?.data?.banners ?? [];

        const items: Banner[] = (rawBanners as BannerApi[])
          .filter(
            (banner) =>
              typeof banner.image?.mobile === "string" &&
              banner.image.mobile.trim().length > 0,
          )
          .map((banner) => ({
            ...banner,
            imageUrl: toImageUrl(banner.image?.mobile),
            slug: toSlug(banner.buttonLink),
          }));

        if (!cancelled) {
          setBanners(items);
          setIndex(0);
        }
      })
      .catch((error: unknown) => {
        console.error("Failed to load homepage banners:", error);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, []);

  // Auto slide
  useEffect(() => {
    if (banners.length < 2) return undefined;

    const timer = setTimeout(() => {
      if (draggingRef.current) return;

      const nextIndex = (index + 1) % banners.length;

      listRef.current?.scrollToOffset({
        offset: nextIndex * snapInterval,
        animated: true,
      });
    }, AUTO_SLIDE_MS);

    return () => clearTimeout(timer);
  }, [index, banners.length, snapInterval, resumeKey]);

  const handleScroll = useCallback(
    (event: NativeSyntheticEvent<NativeScrollEvent>) => {
      const nextIndex = Math.round(
        event.nativeEvent.contentOffset.x / snapInterval,
      );

      const safeIndex = Math.max(0, Math.min(nextIndex, banners.length - 1));

      setIndex(safeIndex);
    },
    [snapInterval, banners.length],
  );

  const handleDragStart = useCallback(() => {
    draggingRef.current = true;
  }, []);

  const handleDragEnd = useCallback(() => {
    draggingRef.current = false;
    setResumeKey((key) => key + 1);
  }, []);

  // Shop Now click: route nahi, sirf context slug set hota hai
  // (tabs layout me products overlay khulta hai, Panel ka tab bhi active ho jata hai)
  const openBannerCategory = useCallback(
    (banner: Banner) => {
      if (!banner.slug) return;

      trackClick(banner.id);
      setSlug(banner.slug);
    },
    [setSlug],
  );

  const goToSlide = useCallback(
    (nextIndex: number) => {
      listRef.current?.scrollToOffset({
        offset: nextIndex * snapInterval,
        animated: true,
      });

      setIndex(nextIndex);
      setResumeKey((key) => key + 1);
    },
    [snapInterval],
  );

  const renderItem = useCallback(
    ({ item }: { item: Banner; index: number }) => (
      <BannerSlide
        banner={item}
        width={slideWidth}
        height={slideHeight}
        onPress={() => openBannerCategory(item)}
      />
    ),
    [slideWidth, slideHeight, openBannerCategory],
  );

  if (loading && banners.length === 0) {
    return (
      <View style={styles.section}>
        <View
          style={[styles.loadingCard, { width: slideWidth, height: slideHeight }]}
        >
          <ActivityIndicator size="small" color={COLORS.green} />
        </View>
      </View>
    );
  }

  if (banners.length === 0) return null;

  return (
    <View style={styles.section}>
      <FlatList
        ref={listRef}
        data={banners}
        keyExtractor={(item) => String(item.id)}
        renderItem={renderItem}
        horizontal
        nestedScrollEnabled
        showsHorizontalScrollIndicator={false}
        scrollEnabled={banners.length > 1}
        snapToInterval={snapInterval}
        snapToAlignment="start"
        decelerationRate="fast"
        disableIntervalMomentum
        scrollEventThrottle={16}
        onScroll={handleScroll}
        onScrollBeginDrag={handleDragStart}
        onScrollEndDrag={handleDragEnd}
        ItemSeparatorComponent={Separator}
        contentContainerStyle={styles.listContent}
        getItemLayout={(_, itemIndex) => ({
          length: snapInterval,
          offset: snapInterval * itemIndex,
          index: itemIndex,
        })}
      />

      {banners.length > 1 && (
        <View style={styles.dots}>
          {banners.map((banner, dotIndex) => {
            const selected = dotIndex === index;

            return (
              <Pressable
                key={String(banner.id)}
                onPress={() => goToSlide(dotIndex)}
                hitSlop={8}
                accessibilityRole="button"
                accessibilityLabel={`Show banner ${dotIndex + 1} of ${banners.length}`}
                accessibilityState={{ selected }}
                style={styles.dotPressable}
              >
                <View style={[styles.dot, selected && styles.dotActive]} />
              </Pressable>
            );
          })}
        </View>
      )}
    </View>
  );
}

const Separator = () => <View style={{ width: SLIDE_GAP }} />;

/* =========================================================
   BANNER CARD
========================================================= */

function BannerSlide({
  banner,
  width,
  height,
  onPress,
}: {
  banner: Banner;
  width: number;
  height: number;
  onPress: () => void;
}) {
  const [imageFailed, setImageFailed] = useState(false);

  useEffect(() => {
    setImageFailed(false);
  }, [banner.imageUrl]);

  // Slide tabhi clickable hai jab category slug mila ho
  const hasAction = !!banner.slug;
  const hasText =
    !!banner.title ||
    !!banner.subtitle ||
    !!banner.description ||
    (!!banner.buttonText && hasAction);

  return (
    <Pressable
      onPress={hasAction ? onPress : undefined}
      accessibilityRole={hasAction ? "button" : undefined}
      accessibilityLabel={
        [banner.altText, banner.title, banner.buttonText]
          .filter(Boolean)
          .join(". ") || "Promotion"
      }
      style={({ pressed }) => [
        styles.slide,
        { width, height },
        imageFailed && styles.imageFallback,
        pressed && hasAction && styles.pressed,
      ]}
    >
      {!imageFailed && (
        <Image
          source={{ uri: banner.imageUrl }}
          resizeMode="cover"
          onError={() => setImageFailed(true)}
          accessibilityIgnoresInvertColors
          style={[styles.bannerImage, { width, height }]}
        />
      )}

      {hasText && (
        <View style={styles.contentPanel}>
          {!!banner.subtitle && (
            <Text style={styles.subtitle} numberOfLines={1}>
              {banner.subtitle}
            </Text>
          )}

          {!!banner.title && (
            <Text style={styles.title} numberOfLines={2}>
              {banner.title}
            </Text>
          )}

          {!!banner.description && (
            <Text style={styles.description} numberOfLines={2}>
              {banner.description}
            </Text>
          )}

          {!!banner.buttonText && hasAction && (
            <View style={styles.cta}>
              <Text style={styles.ctaText} numberOfLines={1}>
                {banner.buttonText}
              </Text>
              <Text style={styles.ctaArrow}>›</Text>
            </View>
          )}
        </View>
      )}
    </Pressable>
  );
}

/* =========================================================
   STYLES
========================================================= */

const styles = StyleSheet.create({
  section: {
    width: "100%",
    alignSelf: "stretch",
    marginTop: 8,
  },

  listContent: {
    paddingHorizontal: 0,
    paddingVertical: 12,
  },

  loadingCard: {
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: COLORS.greenPale,
  },

  slide: {
    position: "relative",
    overflow: "hidden",
    justifyContent: "flex-end",
    borderRadius: 0,
    borderWidth: 0,
    backgroundColor: COLORS.greenPale,
  },

  bannerImage: {
    position: "absolute",
    top: 0,
    left: 0,
  },

  imageFallback: {
    backgroundColor: COLORS.greenPale,
  },

  contentPanel: {
    zIndex: 1,
    width: "100%",
    paddingHorizontal: 18,
    paddingVertical: 16,
    backgroundColor: "transparent",
  },

  subtitle: {
    marginBottom: 5,
    color: "#f3dfa6",
    fontSize: 12,
    fontWeight: "800",
    letterSpacing: 0.4,
  },

  title: {
    color: COLORS.white,
    fontSize: 25,
    lineHeight: 30,
    fontWeight: "800",
  },

  description: {
    marginTop: 6,
    color: "rgba(255,255,255,0.94)",
    fontSize: 13,
    lineHeight: 18,
  },

  cta: {
    minHeight: 42,
    alignSelf: "flex-start",
    marginTop: 13,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    paddingHorizontal: 16,
    backgroundColor: COLORS.green,
    borderRadius: 0,
  },

  ctaText: {
    maxWidth: 220,
    color: COLORS.navy,
    fontSize: 14,
    fontWeight: "800",
  },

  ctaArrow: {
    marginTop: -2,
    color: COLORS.navy,
    fontSize: 24,
    lineHeight: 26,
    fontWeight: "600",
  },

  pressed: {
    opacity: 0.94,
  },

  dots: {
    minHeight: 28,
    marginTop: 3,
    flexDirection: "row",
    alignSelf: "center",
    alignItems: "center",
    gap: 5,
  },

  dotPressable: {
    minWidth: 24,
    minHeight: 24,
    alignItems: "center",
    justifyContent: "center",
  },

  dot: {
    width: 7,
    height: 7,
    borderRadius: 4,
    backgroundColor: COLORS.dotIdle,
  },

  dotActive: {
    width: 22,
    backgroundColor: COLORS.green,
  },
});