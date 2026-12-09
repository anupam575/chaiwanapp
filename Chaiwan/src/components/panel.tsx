import { useCallback, useEffect, useRef, useState } from "react";
import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";

import API, { createAbortController } from "../utils/axiosInstance";
import { useCategory } from "../context/CategoryContext";

// ---------- Types ----------

interface CategoryNode {
  id?: string | number;
  _id?: string | number;
  label?: string;
  name?: string;
  slug?: string;
}

interface NavItem {
  key: string;
  label: string;
  slug: string;
}

// ---------- Component ----------

/**
 * Category tabs (All | Tea | Snacks ...).
 *
 * Route/path logic hata diya gaya hai. Active tab ab CategoryContext ke `slug`
 * se decide hota hai:
 *   - "All"        -> setSlug(null)   (category overlay band, normal tabs screen)
 *   - category tab -> setSlug(slug)   (tabs layout me products overlay khulta hai)
 * "View All" (CategorySection) ya product page ke breadcrumb se slug badle
 * to ye tab bhi apne aap active ho jata hai aur scroll hoke dikhta hai.
 */
export default function Panel() {
  const { slug, setSlug } = useCategory();

  const [items, setItems] = useState<NavItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);

  const scrollRef = useRef<ScrollView>(null);
  // tab key -> x position (active tab ko screen me laane ke liye)
  const tabX = useRef<Record<string, number>>({});

  // Top-level categories only
  useEffect(() => {
    let mounted = true;
    const controller = createAbortController();

    (async () => {
      try {
        setLoading(true);
        setError(false);

        const { data: json } = await API.get("/category/tree", {
          signal: controller.signal,
        });

        if (!mounted) return;

        if (json?.success) {
          const next: NavItem[] = ((json.data as CategoryNode[]) || [])
            .filter((cat) => !!cat?.slug)
            .map(
              (cat, index): NavItem => ({
                key: String(cat.id ?? cat._id ?? cat.slug ?? index),
                label: cat.label || cat.name || "Category",
                slug: cat.slug as string,
              }),
            );
          setItems(next);
        } else {
          setError(true);
        }
      } catch (err: any) {
        if (err?.isCancelled || err?.code === "ERR_CANCELED") return;
        console.error("Failed to load categories for panel:", err?.message || err);
        if (mounted) setError(true);
      } finally {
        if (mounted) setLoading(false);
      }
    })();

    return () => {
      mounted = false;
      controller.abort();
    };
  }, []);

  // Active tab ko visible area me scroll karo
  useEffect(() => {
    if (!slug) {
      scrollRef.current?.scrollTo({ x: 0, animated: true });
      return;
    }
    const x = tabX.current[slug];
    if (x !== undefined) {
      scrollRef.current?.scrollTo({ x: Math.max(0, x - 24), animated: true });
    }
  }, [slug, items.length]);

  const selectAll = useCallback(() => setSlug(null), [setSlug]);
  const selectCategory = useCallback(
    (next: string) => setSlug(slug === next ? slug : next),
    [setSlug, slug],
  );

  const isAllActive = !slug;

  return (
    <View style={styles.header}>
      <ScrollView
        ref={scrollRef}
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.categoryRow}
      >
        <Pressable
          onPress={selectAll}
          accessibilityRole="tab"
          accessibilityState={{ selected: isAllActive }}
          style={[styles.categoryItem, isAllActive && styles.categoryItemActive]}
        >
          <Text style={[styles.categoryText, isAllActive && styles.categoryTextActive]}>
            All
          </Text>
        </Pressable>

        {items.map((item) => {
          const active = slug === item.slug;
          return (
            <Pressable
              key={item.key}
              onPress={() => selectCategory(item.slug)}
              onLayout={(e) => {
                tabX.current[item.slug] = e.nativeEvent.layout.x;
              }}
              accessibilityRole="tab"
              accessibilityState={{ selected: active }}
              style={[styles.categoryItem, active && styles.categoryItemActive]}
            >
              <Text
                style={[styles.categoryText, active && styles.categoryTextActive]}
                numberOfLines={1}
              >
                {item.label}
              </Text>
            </Pressable>
          );
        })}

        {loading && <View style={styles.skeleton} />}
        {error && !loading && <Text style={styles.errorText}>Categories unavailable</Text>}
      </ScrollView>
    </View>
  );
}

// ---------- Styles ----------

const styles = StyleSheet.create({
  header: {
    width: "100%",
    backgroundColor: "#fff",
    borderBottomWidth: 1,
    borderBottomColor: "#e9e9e9",
    zIndex: 40,
  },
  categoryRow: { minHeight: 62, alignItems: "stretch", paddingHorizontal: 16, gap: 24 },
  categoryItem: {
    minWidth: 52,
    alignItems: "center",
    justifyContent: "center",
    borderBottomWidth: 3,
    borderBottomColor: "transparent",
    paddingHorizontal: 4,
    paddingTop: 4,
  },
  categoryItemActive: { borderBottomColor: "#303030" },
  categoryText: { fontSize: 14, fontWeight: "500", color: "#555" },
  categoryTextActive: { color: "#303030", fontWeight: "700" },
  skeleton: {
    width: 76,
    height: 14,
    borderRadius: 7,
    alignSelf: "center",
    backgroundColor: "#ededed",
  },
  errorText: { alignSelf: "center", fontSize: 12, color: "#777" },
});