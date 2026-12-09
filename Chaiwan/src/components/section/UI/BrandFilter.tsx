import { useEffect, useMemo, useState } from "react";
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { MaterialIcons } from "@expo/vector-icons";

import API from "@/utils/axiosInstance";

type BrandId = string | number;

interface Brand {
  id: BrandId;
  name?: string;
  productCount?: number;
  productsCount?: number;
  count?: number;
}

interface BrandFilterProps {
  selectedBrands?: BrandId[];
  setSelectedBrands: (ids: BrandId[]) => void;
}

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
};

export default function BrandFilter({
  selectedBrands = [],
  setSelectedBrands,
}: BrandFilterProps) {
  const [brands, setBrands] = useState<Brand[]>([]);
  const [loading, setLoading] = useState(false);
  const [searchText, setSearchText] = useState("");
  const [searchFocused, setSearchFocused] = useState(false);
  const [showAll, setShowAll] = useState(false);
  const [error, setError] = useState("");

  const selectedBrand =
    selectedBrands?.[0] != null ? String(selectedBrands[0]) : "";

  /* FETCH BRANDS */
  useEffect(() => {
    let mounted = true;

    (async () => {
      try {
        setLoading(true);
        setError("");

        const { data } = await API.get("/brand/all");
        if (!mounted) return;

        if (data?.success === false) {
          setBrands([]);
          setError(data?.message || "Unable to load brands.");
          return;
        }

        setBrands(Array.isArray(data?.data) ? data.data : []);
      } catch (err: any) {
        if (!mounted) return;
        console.error(
          "Brand load failed:",
          err?.response?.data?.message || err?.message || err
        );
        setBrands([]);
        setError(err?.response?.data?.message || "Unable to load brands.");
      } finally {
        if (mounted) setLoading(false);
      }
    })();

    return () => {
      mounted = false;
    };
  }, []);

  /* FILTER LIST */
  const filteredBrands = useMemo(() => {
    const query = searchText.trim().toLowerCase();
    if (!query) return brands;
    return brands.filter((b) =>
      String(b?.name || "").toLowerCase().includes(query)
    );
  }, [brands, searchText]);

  const visibleBrands = showAll
    ? filteredBrands
    : filteredBrands.slice(0, COLLAPSED_COUNT);

  const selectedBrandData = brands.find((b) => String(b?.id) === selectedBrand);

  /* HANDLERS */
  const handleBrandChange = (brandId: string) => {
    if (!brandId) {
      setSelectedBrands([]);
      return;
    }
    // original id type (string/number) wapas bhejo
    const original =
      brands.find((b) => String(b.id) === brandId)?.id ?? brandId;
    setSelectedBrands([original]);
  };

  const handleClearBrand = () => {
    setSelectedBrands([]);
    setSearchText("");
  };

  return (
    <View style={styles.wrap}>
      {/* SELECTED BRAND */}
      {!!selectedBrand && !!selectedBrandData && (
        <View style={styles.selectedBox}>
          <View style={styles.selectedIcon}>
            <MaterialIcons name="check" size={16} color="#fff" />
          </View>
          <View style={styles.flex1}>
            <Text style={styles.selectedLabel}>SELECTED</Text>
            <Text style={styles.selectedName} numberOfLines={1}>
              {selectedBrandData.name}
            </Text>
          </View>
          <Pressable onPress={handleClearBrand} hitSlop={8} style={styles.clearBtn}>
            <Text style={styles.clearText}>Clear</Text>
          </Pressable>
        </View>
      )}

      {/* SEARCH */}
      {brands.length > 6 && (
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
              setShowAll(true);
            }}
            onFocus={() => setSearchFocused(true)}
            onBlur={() => setSearchFocused(false)}
            placeholder="Search brands"
            placeholderTextColor={C.slate400}
            style={[styles.searchInput, searchFocused && styles.searchInputFocused]}
            autoCorrect={false}
            returnKeyType="search"
          />
          {!!searchText && (
            <Pressable
              onPress={() => setSearchText("")}
              hitSlop={8}
              accessibilityLabel="Clear brand search"
              style={styles.searchClear}
            >
              <MaterialIcons name="close" size={16} color={C.slate600} />
            </Pressable>
          )}
        </View>
      )}

      {/* LOADING */}
      {loading && (
        <View style={styles.loading}>
          <ActivityIndicator color={C.green} />
        </View>
      )}

      {/* ERROR */}
      {!loading && !!error && (
        <View style={styles.errorBox}>
          <Text style={styles.errorText}>{error}</Text>
        </View>
      )}

      {/* BRAND LIST */}
      {!loading && !error && (
        <>
          <ScrollView
            style={styles.list}
            nestedScrollEnabled
            keyboardShouldPersistTaps="handled"
          >
            {!searchText && (
              <BrandOption
                id=""
                name="All Brands"
                selected={selectedBrand === ""}
                onChange={handleBrandChange}
                emphasized
              />
            )}

            {visibleBrands.map((brand) => (
              <BrandOption
                key={String(brand.id)}
                id={String(brand.id)}
                name={brand.name || "Unnamed Brand"}
                count={brand.productCount ?? brand.productsCount ?? brand.count}
                selected={selectedBrand === String(brand.id)}
                onChange={handleBrandChange}
              />
            ))}
          </ScrollView>

          {brands.length === 0 && (
            <View style={styles.emptyBox}>
              <Text style={styles.emptyText}>No brands available</Text>
            </View>
          )}

          {brands.length > 0 && filteredBrands.length === 0 && (
            <View style={styles.emptyBox}>
              <MaterialIcons name="search-off" size={28} color={C.slate300} />
              <Text style={styles.emptyText}>No brand found</Text>
              <Pressable onPress={() => setSearchText("")} hitSlop={8}>
                <Text style={styles.linkText}>Clear search</Text>
              </Pressable>
            </View>
          )}

          {!searchText && filteredBrands.length > COLLAPSED_COUNT && (
            <Pressable
              onPress={() => setShowAll((prev) => !prev)}
              style={styles.moreBtn}
              hitSlop={8}
            >
              <Text style={styles.moreText}>
                {showAll
                  ? "Show less"
                  : `Show ${filteredBrands.length - COLLAPSED_COUNT} more`}
              </Text>
              <MaterialIcons
                name={showAll ? "expand-less" : "expand-more"}
                size={18}
                color={C.greenDark}
              />
            </Pressable>
          )}
        </>
      )}
    </View>
  );
}

/* ---------- Single option row ---------- */

interface BrandOptionProps {
  id: string;
  name: string;
  count?: number | null;
  selected: boolean;
  onChange: (id: string) => void;
  emphasized?: boolean;
}

function BrandOption({
  id,
  name,
  count,
  selected,
  onChange,
  emphasized = false,
}: BrandOptionProps) {
  return (
    <Pressable
      onPress={() => onChange(id)}
      accessibilityRole="radio"
      accessibilityState={{ selected }}
      accessibilityLabel={name}
      style={[styles.option, selected && styles.optionSelected]}
    >
      <View style={styles.optionLeft}>
        <View style={[styles.box, selected && styles.boxSelected]}>
          {selected && <MaterialIcons name="check" size={14} color="#fff" />}
        </View>
        <Text
          numberOfLines={1}
          style={[
            styles.optionText,
            { fontWeight: selected || emphasized ? "700" : "500" },
            selected && { color: C.greenDark },
          ]}
        >
          {name}
        </Text>
      </View>

      {count != null && (
        <View style={[styles.countChip, selected && styles.countChipSelected]}>
          <Text style={[styles.countText, selected && { color: C.greenDark }]}>
            {Number(count).toLocaleString("en-IN")}
          </Text>
        </View>
      )}
    </Pressable>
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

  loading: { paddingVertical: 16 },
  errorBox: {
    padding: 12,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: "#ffe4e6",
    backgroundColor: "#fff1f2",
  },
  errorText: { fontSize: 12, lineHeight: 20, color: "#e11d48" },

  list: { maxHeight: 280 },
  option: {
    minHeight: 46,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 12,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 10,
  },
  optionSelected: { backgroundColor: C.greenSoft },
  optionLeft: { flex: 1, flexDirection: "row", alignItems: "center", gap: 12 },
  box: {
    height: 20,
    width: 20,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 6,
    borderWidth: 1.5,
    borderColor: C.slate300,
    backgroundColor: "#fff",
  },
  boxSelected: { borderColor: C.green, backgroundColor: C.green },
  optionText: { flexShrink: 1, fontSize: 14, color: C.slate700 },
  countChip: {
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 999,
    backgroundColor: C.slate100,
  },
  countChipSelected: { backgroundColor: C.greenChip },
  countText: { fontSize: 11, fontWeight: "600", color: C.slate500 },

  emptyBox: {
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 22,
    borderRadius: 12,
    borderWidth: 1,
    borderStyle: "dashed",
    borderColor: C.slate200,
    backgroundColor: C.slate50,
  },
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