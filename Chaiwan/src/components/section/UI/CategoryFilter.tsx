import React, { useEffect, useMemo, useState } from "react";
import {
  ActivityIndicator,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { MaterialIcons } from "@expo/vector-icons";

import API from "@/utils/axiosInstance";

type CategoryId = string | number;

export interface CategoryItem {
  id: CategoryId;
  name?: string;
  parent?: { name?: string } | null;
  productCount?: number;
  productsCount?: number;
  count?: number;
}

interface CategoryFilterProps {
  categories?: CategoryItem[];
  setCategories: (categories: CategoryItem[]) => void;
  selectedCategory?: CategoryId;
  setSelectedCategory: (id: CategoryId) => void;
}

const EMPTY_CATEGORIES: CategoryItem[] = [];
const COLLAPSED_COUNT = 7;

/**
 * CHAI-WAN logo palette: black wordmark + gold emblem on white.
 * (Key names `green*` purane hi rakhe hain; ab ye gold shades hain.)
 */
const C = {
  green: "#b8860b", // logo gold
  greenDark: "#7a5a08", // dark gold (text)
  greenSoft: "#fcf7e8",
  greenBorder: "#e8d49a",
  greenChip: "#f6e9c3",
  ink: "#111111", // logo black
  slate50: "#faf9f5",
  slate100: "#f3f1ec",
  slate200: "#e7e3d9",
  slate300: "#cfcabd",
  slate400: "#9c998f",
  slate500: "#6e6b63",
  slate600: "#4f4d47",
  slate700: "#2d2c29",
  rose: "#e11d48",
};

const errMsg = (err: any) =>
  err?.response?.data?.message || err?.message || err;

export default function CategoryFilter({
  categories = EMPTY_CATEGORIES,
  setCategories,
  selectedCategory = "",
  setSelectedCategory,
}: CategoryFilterProps) {
  const [allCategories, setAllCategories] = useState<CategoryItem[] | null>(null);
  const [childCategories, setChildCategories] = useState<Record<string, CategoryItem[]>>({});
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const [loadingChildren, setLoadingChildren] = useState<Record<string, boolean>>({});
  const [childErrors, setChildErrors] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);
  const [searchLoading, setSearchLoading] = useState(false);
  const [searchText, setSearchText] = useState("");
  const [searchFocused, setSearchFocused] = useState(false);
  const [showAll, setShowAll] = useState(false);
  const [error, setError] = useState("");
  const [searchError, setSearchError] = useState("");

  const selectedKey = selectedCategory === "" ? "" : String(selectedCategory);

  /* FETCH PARENT CATEGORIES */
  useEffect(() => {
    let active = true;

    (async () => {
      try {
        const { data } = await API.get("/category/all?categoryType=parent&limit=all");
        if (!active) return;

        if (data?.success === false) {
          throw new Error(data?.message || "Unable to load categories.");
        }
        setCategories(Array.isArray(data?.categories) ? data.categories : []);
      } catch (err) {
        if (!active) return;
        console.error("Category load failed:", errMsg(err));
        setCategories([]);
        setError("Unable to load categories.");
      } finally {
        if (active) setLoading(false);
      }
    })();

    return () => {
      active = false;
    };
  }, [setCategories]);

  const isSearching = Boolean(searchText.trim());

  /* FETCH ALL CATEGORIES (only when the user starts searching) */
  useEffect(() => {
    if (!isSearching || allCategories !== null || searchError) return;

    let active = true;
    (async () => {
      setSearchLoading(true);
      try {
        const { data } = await API.get("/category/all?limit=all");
        if (!active) return;

        if (data?.success === false) {
          throw new Error(data?.message || "Unable to search categories.");
        }
        setAllCategories(Array.isArray(data?.categories) ? data.categories : []);
      } catch (err) {
        if (!active) return;
        console.error("Category search failed:", errMsg(err));
        setSearchError("Unable to search categories.");
      } finally {
        if (active) setSearchLoading(false);
      }
    })();

    return () => {
      active = false;
    };
  }, [allCategories, isSearching, searchError]);

  const safeCategories = useMemo(
    () => (Array.isArray(categories) ? categories : EMPTY_CATEGORIES),
    [categories]
  );

  const filteredCategories = useMemo(() => {
    if (!isSearching) return safeCategories;
    const query = searchText.trim().toLowerCase();
    return (allCategories || []).filter((c) =>
      String(c?.name || "").toLowerCase().includes(query)
    );
  }, [allCategories, isSearching, safeCategories, searchText]);

  const visibleCategories =
    isSearching || showAll
      ? filteredCategories
      : filteredCategories.slice(0, COLLAPSED_COUNT);

  const selectedCategoryData = useMemo(
    () =>
      [
        ...(allCategories || safeCategories),
        ...Object.values(childCategories).flat(),
      ].find((c) => String(c?.id) === selectedKey),
    [allCategories, safeCategories, childCategories, selectedKey]
  );

  /* HANDLERS */
  const toggleChildren = async (categoryId: CategoryId) => {
    const key = String(categoryId);

    if (expanded[key]) {
      setExpanded((prev) => ({ ...prev, [key]: false }));
      return;
    }

    setExpanded((prev) => ({ ...prev, [key]: true }));
    if (childCategories[key]) return;

    setLoadingChildren((prev) => ({ ...prev, [key]: true }));
    setChildErrors((prev) => ({ ...prev, [key]: "" }));

    try {
      const { data } = await API.get(
        `/category/all?categoryType=child&parentId=${categoryId}&limit=all`
      );
      if (data?.success === false) {
        throw new Error(data?.message || "Unable to load subcategories.");
      }
      setChildCategories((prev) => ({
        ...prev,
        [key]: Array.isArray(data?.categories) ? data.categories : [],
      }));
    } catch (err) {
      console.error("Subcategory load failed:", errMsg(err));
      setChildErrors((prev) => ({
        ...prev,
        [key]: "Unable to load subcategories. Hide and try again.",
      }));
    } finally {
      setLoadingChildren((prev) => ({ ...prev, [key]: false }));
    }
  };

  const handleClearCategory = () => {
    setSelectedCategory("");
    setSearchText("");
    setSearchError("");
    setError("");
  };

  const renderOption = (
    category: CategoryItem,
    child = false,
    accessory: React.ReactNode = null
  ) => {
    const isSelected = selectedKey === String(category?.id);
    const count = category?.productCount ?? category?.productsCount ?? category?.count;

    return (
      <CategoryOption
        key={String(category?.id)}
        id={category?.id}
        name={category?.name || "Unnamed Category"}
        selected={isSelected}
        onChange={setSelectedCategory}
        child={child}
        accessory={
          isSearching && category?.parent?.name ? (
            <View style={styles.parentChip}>
              <Text style={styles.parentChipText} numberOfLines={1}>
                In {category.parent.name}
              </Text>
            </View>
          ) : (
            <View style={styles.accessoryRow}>
              {count != null && (
                <View style={[styles.countChip, isSelected && styles.countChipSelected]}>
                  <Text style={[styles.countText, isSelected && { color: C.greenDark }]}>
                    {Number(count).toLocaleString("en-IN")}
                  </Text>
                </View>
              )}
              {accessory}
            </View>
          )
        }
      />
    );
  };

  return (
    <View style={styles.wrap}>
      {/* SELECTED */}
      {!!selectedKey && !!selectedCategoryData && (
        <View style={styles.selectedBox}>
          <View style={styles.selectedIcon}>
            <MaterialIcons name="check" size={16} color="#fff" />
          </View>
          <View style={styles.flex1}>
            <Text style={styles.selectedLabel}>FILTERING BY</Text>
            <Text style={styles.selectedName} numberOfLines={1}>
              {selectedCategoryData.name}
            </Text>
          </View>
          <Pressable onPress={handleClearCategory} hitSlop={8} style={styles.clearBtn}>
            <Text style={styles.clearText}>Clear</Text>
          </Pressable>
        </View>
      )}

      {/* SEARCH */}
      <View style={styles.searchWrap}>
        <MaterialIcons
          name="search"
          size={20}
          color={searchFocused ? C.green : C.slate400}
          style={styles.searchIcon}
        />
        <TextInput
          value={searchText}
          onChangeText={(text) => {
            setSearchText(text);
            setSearchError("");
          }}
          onFocus={() => setSearchFocused(true)}
          onBlur={() => setSearchFocused(false)}
          placeholder="Search parent and child categories"
          placeholderTextColor={C.slate400}
          style={[styles.searchInput, searchFocused && styles.searchInputFocused]}
          autoCorrect={false}
          returnKeyType="search"
        />
        {!!searchText && (
          <Pressable
            onPress={() => {
              setSearchText("");
              setSearchError("");
            }}
            hitSlop={8}
            accessibilityLabel="Clear category search"
            style={styles.searchClear}
          >
            <MaterialIcons name="close" size={16} color={C.slate600} />
          </Pressable>
        )}
      </View>

      {/* LIST CARD */}
      <View style={styles.card}>
        <View style={styles.cardHeader}>
          <Text style={styles.cardTitle}>{isSearching ? "SEARCH RESULTS" : "CATEGORIES"}</Text>
          <View style={styles.badge}>
            <Text style={styles.badgeText}>
              {isSearching && allCategories === null ? "..." : filteredCategories.length}
            </Text>
          </View>
        </View>

        {loading ? (
          <View style={styles.centerPad}>
            <ActivityIndicator color={C.green} />
          </View>
        ) : error && !isSearching ? (
          <Text style={styles.errorText}>{error}</Text>
        ) : isSearching && searchLoading ? (
          <Text style={styles.infoText}>Searching all categories...</Text>
        ) : searchError ? (
          <Text style={styles.errorText}>{searchError}</Text>
        ) : (
          <View style={styles.list}>
            {!isSearching && (
              <CategoryOption
                id=""
                name="All Categories"
                selected={selectedKey === ""}
                onChange={setSelectedCategory}
                emphasized
              />
            )}

            {visibleCategories.map((category) => {
              const key = String(category.id);
              return (
                <React.Fragment key={key}>
                  {renderOption(
                    category,
                    false,
                    !isSearching && (
                      <Pressable
                        onPress={() => toggleChildren(category.id)}
                        disabled={loadingChildren[key]}
                        accessibilityState={{ expanded: !!expanded[key] }}
                        hitSlop={6}
                        style={[styles.toggleBtn, expanded[key] && styles.toggleBtnOn]}
                      >
                        <Text
                          style={[
                            styles.toggleText,
                            loadingChildren[key] && { color: C.slate400 },
                          ]}
                        >
                          {loadingChildren[key]
                            ? "Loading..."
                            : expanded[key]
                              ? "Hide"
                              : "Show all"}
                        </Text>
                        <MaterialIcons
                          name={expanded[key] ? "expand-less" : "expand-more"}
                          size={16}
                          color={loadingChildren[key] ? C.slate400 : C.greenDark}
                        />
                      </Pressable>
                    )
                  )}

                  {!isSearching && expanded[key] && (
                    <View style={styles.childWrap}>
                      {childErrors[key] ? (
                        <Text style={styles.childError}>{childErrors[key]}</Text>
                      ) : loadingChildren[key] ? (
                        <Text style={styles.childInfo}>Loading subcategories...</Text>
                      ) : (childCategories[key] || []).length > 0 ? (
                        childCategories[key].map((child) => renderOption(child, true))
                      ) : (
                        <Text style={styles.childInfo}>No subcategories found.</Text>
                      )}
                    </View>
                  )}
                </React.Fragment>
              );
            })}

            {filteredCategories.length === 0 && (
              <View style={styles.emptyBox}>
                <MaterialIcons name="search-off" size={28} color={C.slate300} />
                <Text style={styles.emptyText}>No category found</Text>
                {isSearching && (
                  <Pressable onPress={() => setSearchText("")} hitSlop={8}>
                    <Text style={styles.linkText}>Clear search</Text>
                  </Pressable>
                )}
              </View>
            )}
          </View>
        )}
      </View>

      {/* SHOW MORE / FEWER */}
      {!loading && !error && !isSearching && filteredCategories.length > COLLAPSED_COUNT && (
        <Pressable onPress={() => setShowAll((prev) => !prev)} style={styles.moreBtn}>
          <Text style={styles.moreText}>
            {showAll
              ? "Show fewer categories"
              : `Show all ${filteredCategories.length} categories`}
          </Text>
          <MaterialIcons
            name={showAll ? "expand-less" : "expand-more"}
            size={18}
            color={C.greenDark}
          />
        </Pressable>
      )}
    </View>
  );
}

/* ---------- Single option row ---------- */

interface CategoryOptionProps {
  id: CategoryId;
  name: string;
  selected: boolean;
  onChange: (id: CategoryId) => void;
  emphasized?: boolean;
  child?: boolean;
  accessory?: React.ReactNode;
}

function CategoryOption({
  id,
  name,
  selected,
  onChange,
  emphasized = false,
  child = false,
  accessory = null,
}: CategoryOptionProps) {
  return (
    <View
      style={[
        styles.option,
        selected && styles.optionSelected,
        child && { marginLeft: 4 },
      ]}
    >
      <Pressable
        onPress={() => onChange(id)}
        accessibilityRole="radio"
        accessibilityState={{ selected }}
        accessibilityLabel={name}
        style={styles.optionMain}
      >
        <View style={[styles.radio, selected && styles.radioSelected]}>
          {selected && <View style={styles.radioDot} />}
        </View>
        {child && <Text style={styles.childMark}>└</Text>}
        <Text
          numberOfLines={1}
          style={[
            styles.optionText,
            child && { fontSize: 13 },
            { fontWeight: selected || emphasized ? "700" : "500" },
            selected && { color: C.greenDark },
          ]}
        >
          {name}
        </Text>
      </Pressable>
      {accessory}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { width: "100%" },
  flex1: { flex: 1 },

  selectedBox: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    marginBottom: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: C.greenBorder,
    backgroundColor: C.greenSoft,
  },
  selectedIcon: {
    height: 26,
    width: 26,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 13,
    backgroundColor: C.green,
  },
  selectedLabel: { fontSize: 9, fontWeight: "700", letterSpacing: 0.8, color: C.greenDark },
  selectedName: { fontSize: 13, fontWeight: "700", color: C.ink },
  clearBtn: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 999,
    backgroundColor: "#fff",
    borderWidth: 1,
    borderColor: C.greenBorder,
  },
  clearText: { fontSize: 11, fontWeight: "700", color: C.greenDark },

  searchWrap: { marginBottom: 12, justifyContent: "center" },
  searchIcon: { position: "absolute", left: 12, zIndex: 1 },
  searchInput: {
    height: 46,
    borderRadius: 12,
    borderWidth: 1.5,
    borderColor: C.slate200,
    backgroundColor: C.slate50,
    paddingLeft: 40,
    paddingRight: 38,
    fontSize: 13,
    color: C.ink,
  },
  searchInputFocused: { borderColor: C.green, backgroundColor: "#fff" },
  searchClear: {
    position: "absolute",
    right: 10,
    height: 26,
    width: 26,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 13,
    backgroundColor: C.slate100,
  },

  card: {
    overflow: "hidden",
    borderRadius: 14,
    borderWidth: 1,
    borderColor: C.slate200,
    backgroundColor: "#fff",
  },
  cardHeader: {
    minHeight: 40,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
    paddingHorizontal: 14,
    borderBottomWidth: 1,
    borderBottomColor: C.slate100,
    backgroundColor: C.slate50,
  },
  cardTitle: { fontSize: 10, fontWeight: "800", letterSpacing: 0.9, color: C.slate600 },
  badge: {
    minWidth: 24,
    alignItems: "center",
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 999,
    backgroundColor: C.greenChip,
  },
  badgeText: { fontSize: 10, fontWeight: "800", color: C.greenDark },

  centerPad: { padding: 18 },
  errorText: { padding: 14, fontSize: 12, lineHeight: 20, color: C.rose },
  infoText: { padding: 18, textAlign: "center", fontSize: 12, color: C.slate500 },

  list: { padding: 6, gap: 2 },
  option: {
    minHeight: 46,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 10,
  },
  optionSelected: { backgroundColor: C.greenSoft },
  optionMain: { flex: 1, minWidth: 0, flexDirection: "row", alignItems: "center", gap: 10, minHeight: 34 },
  optionText: { flexShrink: 1, fontSize: 14, color: C.slate700 },
  radio: {
    height: 20,
    width: 20,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 10,
    borderWidth: 1.5,
    borderColor: C.slate300,
    backgroundColor: "#fff",
  },
  radioSelected: { borderColor: C.green, backgroundColor: C.green },
  radioDot: { height: 8, width: 8, borderRadius: 4, backgroundColor: "#fff" },
  childMark: { color: C.slate300 },

  accessoryRow: { flexDirection: "row", alignItems: "center", gap: 6 },
  countChip: {
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 999,
    backgroundColor: C.slate100,
  },
  countChipSelected: { backgroundColor: C.greenChip },
  countText: { fontSize: 11, fontWeight: "600", color: C.slate500 },
  parentChip: {
    maxWidth: "40%",
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
    backgroundColor: C.slate100,
  },
  parentChipText: { fontSize: 10, fontWeight: "500", color: C.slate500 },

  toggleBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 2,
    paddingLeft: 10,
    paddingRight: 6,
    paddingVertical: 5,
    borderRadius: 999,
    backgroundColor: C.greenSoft,
  },
  toggleBtnOn: { backgroundColor: C.greenChip },
  toggleText: { fontSize: 11, fontWeight: "700", color: C.greenDark },

  childWrap: {
    marginLeft: 20,
    paddingLeft: 6,
    marginBottom: 4,
    borderLeftWidth: 2,
    borderLeftColor: C.greenBorder,
  },
  childError: { paddingHorizontal: 8, paddingVertical: 8, fontSize: 11, color: C.rose },
  childInfo: { paddingHorizontal: 8, paddingVertical: 8, fontSize: 11, color: C.slate500 },

  emptyBox: { alignItems: "center", gap: 6, paddingHorizontal: 12, paddingVertical: 24 },
  emptyText: { fontSize: 13, fontWeight: "600", color: C.slate600 },
  linkText: { fontSize: 12, fontWeight: "700", color: C.greenDark },

  moreBtn: {
    marginTop: 10,
    height: 42,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 4,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: C.greenBorder,
    backgroundColor: C.greenSoft,
  },
  moreText: { fontSize: 12, fontWeight: "700", color: C.greenDark },
});