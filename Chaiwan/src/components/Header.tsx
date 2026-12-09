import React, { useEffect, useMemo, useState, type ReactNode } from "react";
import {
  ActivityIndicator,
  BackHandler,
  Image,
  Keyboard,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
  useWindowDimensions,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useRouter, usePathname, type Href } from "expo-router";
import { MaterialIcons } from "@expo/vector-icons";
import { useDispatch, useSelector } from "react-redux";

import {
  setSearchKeyword,
  clearSearchKeyword,
} from "../redux/slices/searchSlice";
import {
  fetchSuggestions,
  clearSuggestions,
} from "../redux/slices/suggestionsSlice";
import { fetchWishlist } from "../redux/slices/wishlistSlice";

import ProductQuantityBadge from "../components/section/ProductQuantityBadge";
import type { ProductQuantitySource } from "../utils/productQuantity";

/* =========================================================
   CONFIG
   .env: EXPO_PUBLIC_API_URL=https://ecomapi.disgenservices.in/api/v1
========================================================= */

// API base (already includes /api/v1 from .env)
export const API_URL = (process.env.EXPO_PUBLIC_API_URL ?? "").replace(
  /\/+$/,
  "",
);

// Images server root se aati hain (/api/v1 ke bina)
export const IMAGE_BASE = API_URL.replace(/\/api\/v1$/, "");

// Company details (name, logo...) wali API ka path.
const COMPANY_ENDPOINT = "/company/company-settings";

// Orders ka ek hi route rakha hai.
const ORDERS_ROUTE = "/my-orders";

const ROUTES = {
  home: "/",
  // Expo Router file: src/app/(app)/(tabs)/shop.tsx -> public URL /shop
  shop: "/shop",
  cart: "/cart",
  wishlist: "/wishlist",
  orders: ORDERS_ROUTE,
  account: "/account",
  // App ab OTP login use karta hai (email/password login nahi)
  login: "/auth/otp",
  shopSearch: (keyword: string) => `/shop?keyword=${encodeURIComponent(keyword)}`,
  shopProduct: (id: string | number, keyword: string) => `/shop?productId=${encodeURIComponent(String(id))}&keyword=${encodeURIComponent(keyword)}`,
} as const;

const HEADER_ROW_HEIGHT = 64;

/* ---------------------------------------------------------
   THEME — CHAI-WAN logo ke colors se match
--------------------------------------------------------- */
const COLORS = {
  ink: "#0b1b33", // logo ka deep navy
  navy: "#0b1b33", // submit button (pehle missing tha)
  white: "#ffffff", // search box bg (pehle missing tha)
  gold: "#c99a2e",
  goldDark: "#a67c1a",
  goldText: "#a67c1a",
  goldSoft: "#fbf4e3",
  goldBorder: "#ead8a4",
  border: "#e5e7eb",
  line: "#eee9dd",
  cream: "#fcf8ee",
  creamSoft: "#faf8f3",
  muted: "#64748b",
  faint: "#94a3b8",
};

const GOLD_RGB = "201,154,46";

const RIPPLE = { color: `rgba(${GOLD_RGB},0.22)`, borderless: true, radius: 24 };
const RIPPLE_BOX = { color: `rgba(${GOLD_RGB},0.14)` };

/* =========================================================
   TYPES
========================================================= */

interface AuthUser {
  name?: string;
  avatar?: { url?: string } | null;
  avatarUrl?: string;
  profileImage?: { url?: string } | string | null;
}

interface CompanyInfo {
  name?: string;
  tagline?: string;
  logo?: string | null;
}

interface NamedItem {
  name?: string;
}

interface CartItem {
  quantity?: number | string;
  qty?: number | string;
  count?: number | string;
  unitPrice?: number | string;
  price?: number | string;
  product?: CartProduct;
  general?: CartProduct["general"];
}

interface CartProduct {
  general?: { salePrice?: number | string; regularPrice?: number | string };
}

interface Suggestion extends ProductQuantitySource {
  id?: string | number;
  productName?: string;
  price?: number | string;
  thumbnail?: { url?: string } | null;
  categories?: NamedItem[];
  brands?: NamedItem[];
  general?: ProductQuantitySource["general"] & {
    salePrice?: number | string;
    regularPrice?: number | string;
  };
}

interface RootStateLike {
  auth: { user: AuthUser | null; isAuthenticated: boolean };
  cart?: { cart?: { items?: CartItem[] } };
  wishlist?: { items?: unknown[] };
  suggestions?: { list?: Suggestion[]; loading?: boolean };
}

/* =========================================================
   HELPERS
========================================================= */

const resolveImageUrl = (raw?: string | null) => {
  if (typeof raw !== "string" || !raw.trim()) return "";
  if (/^https?:\/\//i.test(raw)) return raw;
  return `${IMAGE_BASE}${raw.startsWith("/") ? "" : "/"}${raw}`;
};

const getRawAvatar = (user: AuthUser | null | undefined) => {
  const pi = user?.profileImage;
  return (
    user?.avatar?.url ||
    user?.avatarUrl ||
    (typeof pi === "object" ? pi?.url : pi)
  );
};

const getCartCount = (items: unknown) =>
  Array.isArray(items)
    ? (items as CartItem[]).reduce(
        (total, item) =>
          total + Number(item?.quantity || item?.qty || item?.count || 1),
        0,
      )
    : 0;

const isRouteActive = (pathname: string, route: string) =>
  route === "/"
    ? pathname === "/"
    : pathname === route || pathname.startsWith(`${route}/`);

/* =========================================================
   COMPANY (dynamic logo + name)
========================================================= */

let companyCache: CompanyInfo | null = null;
let companyPromise: Promise<CompanyInfo | null> | null = null;

const loadCompany = (): Promise<CompanyInfo | null> => {
  if (companyCache) return Promise.resolve(companyCache);

  if (!companyPromise) {
    companyPromise = fetch(`${API_URL}${COMPANY_ENDPOINT}`)
      .then((res) => res.json())
      .then((json) => {
        if (json?.success && json?.company) {
          companyCache = json.company as CompanyInfo;
        }
        return companyCache;
      })
      .catch(() => null)
      .finally(() => {
        companyPromise = null;
      });
  }

  return companyPromise;
};

function useCompany() {
  const [company, setCompany] = useState<CompanyInfo | null>(companyCache);

  useEffect(() => {
    if (companyCache) return;
    let alive = true;
    loadCompany().then((data) => {
      if (alive && data) setCompany(data);
    });
    return () => {
      alive = false;
    };
  }, []);

  return company;
}

/* =========================================================
   HEADER
========================================================= */

export default function ButtonAppBar() {
  const dispatch = useDispatch<any>();
  const router = useRouter();
  const pathname = usePathname();
  const insets = useSafeAreaInsets();
  const company = useCompany();

  const authUser = useSelector((state: RootStateLike) => state?.auth?.user ?? null);
  const user = authUser;
  const isAuthenticated = Boolean(authUser);
  const wishlistItems =
    useSelector((state: RootStateLike) => state?.wishlist?.items) || [];

  useEffect(() => {
    if (isAuthenticated) {
      dispatch(fetchWishlist());
    }
  }, [isAuthenticated, dispatch]);

  const [searchOpen, setSearchOpen] = useState(false);

  useEffect(() => {
    if (!searchOpen) return;
    const sub = BackHandler.addEventListener("hardwareBackPress", () => {
      setSearchOpen(false);
      return true;
    });
    return () => sub.remove();
  }, [searchOpen]);

  // Logout ke baad purani photo/naam bilkul nahi dikhna chahiye
  const avatarUrl = useMemo(
    () => (isAuthenticated ? resolveImageUrl(getRawAvatar(user)) : ""),
    [user, isAuthenticated],
  );

  const accountActive = isRouteActive(pathname, ROUTES.account);
  const wishlistActive = isRouteActive(pathname, ROUTES.wishlist);

  useEffect(() => {
    if (!isRouteActive(pathname, ROUTES.shop)) {
      dispatch(clearSearchKeyword());
    }
  }, [pathname, dispatch]);

  const go = (href: string) => router.push(href as Href);

  const handleAvatarPress = () => {
    const target = isAuthenticated ? ROUTES.account : ROUTES.login;
    setSearchOpen(false);
    try {
      router.push(target as Href);
    } catch (e) {
      console.log("router.push ERROR", e);
    }
  };

  const handleWishlistPress = () => {
    setSearchOpen(false);
    const target = isAuthenticated ? ROUTES.wishlist : ROUTES.login;
    try {
      router.push(target as Href);
    } catch (e) {
      console.log("router.push ERROR", e);
    }
  };

  return (
    <View style={[styles.header, { paddingTop: insets.top }]}>
      <View style={styles.headerRow}>
        <Pressable
          onPress={() => go(ROUTES.home)}
          accessibilityRole="link"
          accessibilityLabel="Go to home page"
          style={styles.logoWrap}
        >
          <BrandLogo company={company} />
        </Pressable>

        <View style={styles.actions}>
          <IconButton
            label={searchOpen ? "Close product search" : "Open product search"}
            onPress={() => setSearchOpen((p) => !p)}
            active={searchOpen}
          >
            <MaterialIcons
              name={searchOpen ? "close" : "search"}
              size={22}
              color={searchOpen ? COLORS.goldDark : COLORS.ink}
            />
          </IconButton>

          <IconButton
            label={`Wishlist with ${wishlistItems.length} saved items`}
            onPress={handleWishlistPress}
            active={wishlistActive}
          >
            <MaterialIcons
              name={wishlistItems.length > 0 ? "favorite" : "favorite-border"}
              size={22}
              color={wishlistItems.length > 0 ? "#f43f5e" : COLORS.ink}
            />
            <Badge count={wishlistItems.length} style={styles.badgeOnButton} />
          </IconButton>

          {/* Login ho to photo / naam ke initials, logout ho to simple person icon */}
          <Pressable
            onPress={handleAvatarPress}
            accessibilityRole="button"
            accessibilityLabel={isAuthenticated ? "Open account" : "Sign in"}
            android_ripple={RIPPLE}
            style={[styles.avatarBtn, accountActive && styles.avatarBtnActive]}
          >
            <ProfileAvatar
              key={`${avatarUrl}-${isAuthenticated ? user?.name || "" : "guest"}`}
              src={avatarUrl}
              name={isAuthenticated ? user?.name : ""}
              size={34}
            />
          </Pressable>
        </View>
      </View>

      {searchOpen && (
        <View style={styles.searchWrap}>
          <MergedSearchBar onNavigate={() => setSearchOpen(false)} />
        </View>
      )}
    </View>
  );
}

/* =========================================================
   BRAND LOGO
========================================================= */

function BrandLogo({ company }: { company: CompanyInfo | null }) {
  const [failed, setFailed] = useState(false);
  const logoUrl = resolveImageUrl(company?.logo);
  const name = company?.name?.trim() || "";

  useEffect(() => {
    setFailed(false);
  }, [logoUrl]);

  if (logoUrl && !failed) {
    return (
      <Image
        source={{ uri: logoUrl }}
        onError={() => setFailed(true)}
        resizeMode="contain"
        accessibilityLabel={name ? `${name} logo` : "Company logo"}
        style={styles.logoImg}
      />
    );
  }

  if (!name) return null;

  return (
    <Text style={styles.logoText} numberOfLines={1}>
      {name}
    </Text>
  );
}

/* =========================================================
   BOTTOM NAVIGATION
========================================================= */

export function MobileBottomNav() {
  const dispatch = useDispatch<any>();
  const router = useRouter();
  const pathname = usePathname();
  const insets = useSafeAreaInsets();
  const cartItems =
    useSelector((state: RootStateLike) => state?.cart?.cart?.items) || [];

  const cartCount = useMemo(() => getCartCount(cartItems), [cartItems]);

  const go = (href: string) => {
    if (!isRouteActive(href, ROUTES.shop)) {
      dispatch(clearSearchKeyword());
    }
    router.push(href as Href);
  };

  return (
    <View
      style={[styles.bottomNav, { paddingBottom: Math.max(8, insets.bottom) }]}
    >
      <NavItem
        label="Home"
        active={isRouteActive(pathname, ROUTES.home)}
        onPress={() => go(ROUTES.home)}
        icon={(c) => <MaterialIcons name="home" size={24} color={c} />}
      />
      <NavItem
        label="Shop"
        active={isRouteActive(pathname, ROUTES.shop)}
        onPress={() => go(ROUTES.shop)}
        icon={(c) => <MaterialIcons name="grid-view" size={22} color={c} />}
      />
      <NavItem
        label="Orders"
        active={isRouteActive(pathname, ROUTES.orders)}
        onPress={() => go(ROUTES.orders)}
        icon={(c) => <MaterialIcons name="receipt-long" size={23} color={c} />}
      />
      <NavItem
        label="Cart"
        active={isRouteActive(pathname, ROUTES.cart)}
        onPress={() => go(ROUTES.cart)}
        icon={(c) => (
          <View>
            <MaterialIcons name="shopping-cart" size={23} color={c} />
            <Badge count={cartCount} style={styles.badgeOnNav} />
          </View>
        )}
      />
    </View>
  );
}

function NavItem({
  label,
  icon,
  active,
  onPress,
}: {
  label: string;
  icon: (color: string) => ReactNode;
  active: boolean;
  onPress: () => void;
}) {
  const color = active ? COLORS.goldDark : COLORS.muted;
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="link"
      accessibilityLabel={label}
      accessibilityState={{ selected: active }}
      android_ripple={RIPPLE_BOX}
      style={styles.navItem}
    >
      <View style={[styles.navIcon, active && styles.navIconActive]}>
        {icon(color)}
      </View>
      <Text
        style={[styles.navLabel, { color }, active && styles.navLabelActive]}
        numberOfLines={1}
      >
        {label}
      </Text>
    </Pressable>
  );
}

/* =========================================================
   SMALL PIECES
========================================================= */

function IconButton({
  children,
  label,
  onPress,
  active,
}: {
  children: ReactNode;
  label: string;
  onPress: () => void;
  active?: boolean;
}) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={label}
      android_ripple={RIPPLE}
      style={[styles.iconBtn, active && styles.iconBtnActive]}
    >
      {children}
    </Pressable>
  );
}

function Badge({
  count,
  style,
}: {
  count: number;
  style?: object;
}) {
  if (!count || count <= 0) return null;
  return (
    <View style={[styles.badge, style]} pointerEvents="none">
      <Text style={styles.badgeText}>{count > 99 ? "99+" : count}</Text>
    </View>
  );
}

/* ---------------------------------------------------------
   ProfileAvatar
   - photo hai      -> photo
   - naam hai       -> naam ke initials (login ke baad)
   - kuch nahi hai  -> simple person icon (logout / guest)
--------------------------------------------------------- */
function ProfileAvatar({
  src,
  name,
  size = 34,
}: {
  src?: string;
  name?: string;
  size?: number;
}) {
  const [imageFailed, setImageFailed] = useState(false);

  const cleanName = String(name || "").trim();
  const initials = cleanName
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0].toUpperCase())
    .join("");

  const dims = { width: size, height: size, borderRadius: size / 2 };

  if (src && !imageFailed) {
    return (
      <Image
        source={{ uri: src }}
        onError={() => setImageFailed(true)}
        accessibilityLabel={`${cleanName || "Account"} profile`}
        style={[styles.avatarImg, dims]}
      />
    );
  }

  if (initials) {
    return (
      <View
        accessibilityLabel={`${cleanName} profile`}
        style={[styles.avatarFallback, dims]}
      >
        <Text style={styles.avatarInitials}>{initials}</Text>
      </View>
    );
  }

  // Logout / guest: khali circle me sirf person icon
  return (
    <View accessibilityLabel="Sign in" style={[styles.avatarGuest, dims]}>
      <MaterialIcons name="person-outline" size={size * 0.6} color={COLORS.muted} />
    </View>
  );
}

/* =========================================================
   MERGED SEARCH BAR
========================================================= */

function MergedSearchBar({ onNavigate }: { onNavigate?: () => void }) {
  const [keyword, setKeyword] = useState("");
  const [showDropdown, setShowDropdown] = useState(false);
  const [focused, setFocused] = useState(true);

  const dispatch = useDispatch<any>();
  const router = useRouter();
  const { height: windowHeight } = useWindowDimensions();

  const suggestions =
    useSelector((state: RootStateLike) => state?.suggestions?.list) || [];
  const suggestionsLoading =
    useSelector((state: RootStateLike) => state?.suggestions?.loading) || false;

  useEffect(() => {
    return () => {
      dispatch(clearSuggestions());
    };
  }, [dispatch]);

  useEffect(() => {
    const trimmed = keyword.trim();

    if (!trimmed) {
      dispatch(clearSuggestions());
      setShowDropdown(false);
      return;
    }

    const timer = setTimeout(() => {
      dispatch(fetchSuggestions(trimmed));
      setShowDropdown(true);
    }, 300);

    return () => clearTimeout(timer);
  }, [keyword, dispatch]);

  const handleSubmit = () => {
    const trimmed = keyword.trim();
    if (!trimmed) return;

    dispatch(setSearchKeyword(trimmed));
    dispatch(clearSuggestions());
    setShowDropdown(false);
    Keyboard.dismiss();
    onNavigate?.();

    router.push(ROUTES.shopSearch(trimmed) as Href);
  };

  const handleSelectSuggestion = (suggestion: Suggestion) => {
    if (suggestion?.id === undefined || suggestion?.id === null) return;

    const productName = suggestion.productName?.trim() || "";
    dispatch(setSearchKeyword(productName));
    dispatch(clearSuggestions());
    setShowDropdown(false);
    setKeyword("");
    Keyboard.dismiss();
    onNavigate?.();

    router.push(ROUTES.shopProduct(suggestion.id, productName) as Href);
  };

  const clearInput = () => {
    setKeyword("");
    setShowDropdown(false);
    dispatch(clearSearchKeyword());
    dispatch(clearSuggestions());
  };

  const formatNames = (items?: NamedItem[]) => {
    if (!Array.isArray(items) || items.length === 0) return "";
    return items
      .map((item) => item?.name)
      .filter(Boolean)
      .join(", ");
  };

  const formatPrice = (price: unknown) => {
    if (price === null || price === undefined || price === "") return null;
    return `₹${Number(price).toLocaleString("en-IN")}`;
  };

  const dropdownMaxHeight = Math.min(360, windowHeight * 0.35);
  const canSubmit = keyword.trim().length > 0;

  return (
    <View>
      <View
        style={[styles.searchBox, focused && styles.searchBoxFocused]}
        accessibilityRole="search"
      >
        <MaterialIcons
          name="search"
          size={22}
          color={focused ? COLORS.gold : COLORS.faint}
          style={styles.searchLeadIcon}
        />

        <TextInput
          value={keyword}
          onChangeText={setKeyword}
          onSubmitEditing={handleSubmit}
          onFocus={() => {
            setFocused(true);
            if (keyword.trim()) setShowDropdown(true);
          }}
          onBlur={() => setFocused(false)}
          autoFocus
          placeholder="Search products, brands or categories"
          placeholderTextColor={COLORS.faint}
          selectionColor={COLORS.gold}
          returnKeyType="search"
          autoCorrect={false}
          autoCapitalize="none"
          accessibilityLabel="Search products"
          style={styles.searchInput}
        />

        {keyword.length > 0 && (
          <Pressable
            onPress={clearInput}
            accessibilityRole="button"
            accessibilityLabel="Clear search"
            android_ripple={RIPPLE}
            style={styles.clearBtn}
          >
            <MaterialIcons name="cancel" size={19} color={COLORS.faint} />
          </Pressable>
        )}

        <Pressable
          onPress={handleSubmit}
          disabled={!canSubmit}
          accessibilityRole="button"
          accessibilityLabel="Submit product search"
          style={[styles.submitBtn, !canSubmit && styles.submitBtnDisabled]}
        >
          <MaterialIcons name="arrow-forward" size={20} color="#fff" />
        </Pressable>
      </View>

      {showDropdown && keyword.trim().length > 0 && (
        <View style={styles.suggestBox}>
          {suggestionsLoading ? (
            <View style={styles.suggestLoading}>
              <ActivityIndicator size="small" color={COLORS.goldText} />
              <Text style={styles.suggestLoadingText}>Searching products...</Text>
            </View>
          ) : suggestions.length > 0 ? (
            <>
              <View style={styles.suggestHeader}>
                <Text style={styles.suggestHeaderText}>
                  {suggestions.length} suggestion{suggestions.length === 1 ? "" : "s"}
                </Text>
              </View>

              <ScrollView
                keyboardShouldPersistTaps="handled"
                style={{ maxHeight: dropdownMaxHeight }}
                nestedScrollEnabled
              >
                {suggestions.map((suggestion, index) => {
                  const categoryNames = formatNames(suggestion?.categories);
                  const brandNames = formatNames(suggestion?.brands);
                  const price = formatPrice(
                    suggestion?.general?.salePrice ??
                      suggestion?.general?.regularPrice ??
                      suggestion?.price,
                  );
                  const isLast = index === suggestions.length - 1;
                  const thumbUrl = resolveImageUrl(suggestion?.thumbnail?.url);

                  return (
                    <Pressable
                      key={String(suggestion?.id ?? index)}
                      onPress={() => handleSelectSuggestion(suggestion)}
                      accessibilityRole="button"
                      android_ripple={RIPPLE_BOX}
                      style={({ pressed }) => [
                        styles.suggestItem,
                        !isLast && styles.suggestItemBorder,
                        pressed && styles.suggestItemPressed,
                      ]}
                    >
                      <View style={styles.thumb}>
                        {thumbUrl ? (
                          <Image
                            source={{ uri: thumbUrl }}
                            style={styles.thumbImg}
                            resizeMode="contain"
                            accessibilityLabel={suggestion?.productName || "Product"}
                          />
                        ) : (
                          <MaterialIcons name="inventory-2" size={22} color={COLORS.faint} />
                        )}
                      </View>

                      <View style={styles.flex1}>
                        <Text style={styles.suggestName} numberOfLines={2}>
                          {suggestion?.productName || "Unnamed product"}
                        </Text>

                        <View style={styles.metaRow}>
                          {brandNames ? (
                            <View style={styles.brandChip}>
                              <Text style={styles.brandChipText} numberOfLines={1}>
                                {brandNames}
                              </Text>
                            </View>
                          ) : null}
                          {categoryNames ? (
                            <Text style={styles.suggestMeta} numberOfLines={1}>
                              {categoryNames}
                            </Text>
                          ) : null}
                        </View>

                        <ProductQuantityBadge
                          product={suggestion}
                          style={styles.qtyBadge}
                        />
                      </View>

                      <View style={styles.suggestRight}>
                        {price ? (
                          <Text style={styles.suggestPrice}>{price}</Text>
                        ) : null}
                        <MaterialIcons
                          name="north-west"
                          size={15}
                          color={COLORS.faint}
                          style={{ marginTop: 6 }}
                        />
                      </View>
                    </Pressable>
                  );
                })}
              </ScrollView>

              <Pressable
                onPress={handleSubmit}
                android_ripple={RIPPLE_BOX}
                style={styles.seeAllRow}
                accessibilityRole="button"
              >
                <MaterialIcons name="search" size={18} color={COLORS.goldDark} />
                <Text style={styles.seeAllText} numberOfLines={1}>
                  See all results for “{keyword.trim()}”
                </Text>
              </Pressable>
            </>
          ) : (
            <View style={styles.suggestEmpty}>
              <View style={styles.emptyIcon}>
                <MaterialIcons name="search-off" size={26} color={COLORS.gold} />
              </View>
              <Text style={styles.suggestEmptyTitle}>No products found</Text>
              <Text style={styles.suggestEmptySub}>
                Try another keyword for “{keyword}”.
              </Text>
            </View>
          )}
        </View>
      )}
    </View>
  );
}

/* =========================================================
   STYLES
========================================================= */

const styles = StyleSheet.create({
  flex1: { flex: 1 },

  header: {
    width: "100%",
    backgroundColor: "#ffffff",
    borderBottomWidth: 1,
    borderBottomColor: COLORS.line,
    paddingHorizontal: 14,
    elevation: 3,
    shadowColor: COLORS.ink,
    shadowOpacity: 0.06,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 3 },
    zIndex: 50,
  },
  headerRow: {
    height: HEADER_ROW_HEIGHT,
    flexDirection: "row",
    alignItems: "center",
  },
  logoWrap: {
    height: 48,
    justifyContent: "center",
    flexShrink: 1,
    paddingRight: 8,
  },
  logoImg: {
    height: 40,
    width: 160,
  },
  logoText: {
    fontSize: 20,
    fontWeight: "800",
    letterSpacing: 0.3,
    color: COLORS.ink,
  },
  actions: {
    marginLeft: "auto",
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  iconBtn: {
    height: 42,
    width: 42,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 21,
    backgroundColor: COLORS.creamSoft,
    borderWidth: 1,
    borderColor: COLORS.line,
  },
  iconBtnActive: {
    backgroundColor: COLORS.goldSoft,
    borderColor: COLORS.goldBorder,
  },
  avatarBtn: {
    height: 42,
    width: 42,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 21,
    borderWidth: 2,
    borderColor: "transparent",
  },
  avatarBtnActive: { borderColor: COLORS.gold },
  searchWrap: { paddingHorizontal: 6, paddingBottom: 12, paddingTop: 4 },

  badge: {
    position: "absolute",
    minWidth: 18,
    height: 18,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 9,
    backgroundColor: COLORS.ink,
    paddingHorizontal: 4,
    borderWidth: 1.5,
    borderColor: "#fff",
  },
  badgeOnButton: { right: -4, top: -4 },
  badgeOnNav: { right: -10, top: -6 },
  badgeText: { fontSize: 9, fontWeight: "800", color: "#ffffff" },

  avatarImg: {
    borderWidth: 1,
    borderColor: `rgba(${GOLD_RGB},0.45)`,
    backgroundColor: COLORS.goldSoft,
  },
  avatarFallback: {
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: COLORS.ink,
  },
  avatarInitials: {
    fontSize: 12,
    fontWeight: "700",
    letterSpacing: 0.5,
    color: COLORS.gold,
  },
  avatarGuest: {
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: COLORS.creamSoft,
    borderWidth: 1,
    borderColor: COLORS.line,
  },

  searchBox: {
    minHeight: 54,
    flexDirection: "row",
    alignItems: "center",
    borderRadius: 13,
    borderWidth: 1.25,
    borderColor: COLORS.border,
    backgroundColor: COLORS.white,
    paddingLeft: 14,
    paddingRight: 5,
    shadowColor: COLORS.ink,
    shadowOpacity: 0.045,
    shadowRadius: 7,
    shadowOffset: { width: 0, height: 2 },
    elevation: 1,
  },
  searchBoxFocused: {
    borderColor: COLORS.gold,
    backgroundColor: "#fff",
    shadowColor: COLORS.gold,
    shadowOpacity: 0.12,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 2 },
    elevation: 2,
  },
  searchLeadIcon: { marginRight: 10 },
  searchInput: {
    flex: 1,
    minWidth: 0,
    height: "100%",
    paddingVertical: 0,
    fontSize: 15,
    color: COLORS.ink,
  },
  clearBtn: {
    width: 32,
    height: 38,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 9,
    marginRight: 2,
  },
  submitBtn: {
    width: 42,
    height: 42,
    borderRadius: 10,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: COLORS.navy,
  },
  submitBtnDisabled: { backgroundColor: "#c9c8c3" },

  suggestBox: {
    marginTop: 8,
    overflow: "hidden",
    borderRadius: 18,
    borderWidth: 1,
    borderColor: COLORS.line,
    backgroundColor: "#fff",
    shadowColor: COLORS.ink,
    shadowOpacity: 0.08,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 6 },
    elevation: 6,
  },
  suggestHeader: {
    paddingHorizontal: 16,
    paddingVertical: 10,
    backgroundColor: COLORS.creamSoft,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.line,
  },
  suggestHeaderText: {
    fontSize: 11,
    fontWeight: "700",
    letterSpacing: 0.6,
    textTransform: "uppercase",
    color: COLORS.muted,
  },
  suggestLoading: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    paddingVertical: 24,
  },
  suggestLoadingText: { fontSize: 13, color: COLORS.muted },
  suggestItem: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingHorizontal: 14,
    paddingVertical: 12,
    backgroundColor: "#fff",
  },
  suggestItemBorder: { borderBottomWidth: 1, borderBottomColor: "#f3efe4" },
  suggestItemPressed: { backgroundColor: COLORS.cream },
  thumb: {
    height: 54,
    width: 54,
    alignItems: "center",
    justifyContent: "center",
    overflow: "hidden",
    borderWidth: 1,
    borderColor: COLORS.line,
    borderRadius: 14,
    backgroundColor: COLORS.creamSoft,
    padding: 4,
  },
  thumbImg: { height: "100%", width: "100%" },
  suggestName: {
    fontSize: 14,
    fontWeight: "700",
    lineHeight: 19,
    color: COLORS.ink,
  },
  metaRow: {
    marginTop: 4,
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    flexWrap: "wrap",
  },
  brandChip: {
    borderRadius: 999,
    backgroundColor: COLORS.goldSoft,
    paddingHorizontal: 8,
    paddingVertical: 2,
    maxWidth: 110,
  },
  brandChipText: { fontSize: 10, fontWeight: "700", color: COLORS.goldDark },
  suggestMeta: { flexShrink: 1, fontSize: 11, color: COLORS.muted },
  qtyBadge: { marginTop: 5 },
  suggestRight: { alignItems: "flex-end", alignSelf: "stretch", justifyContent: "center" },
  suggestPrice: { fontSize: 15, fontWeight: "800", color: COLORS.ink },
  seeAllRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    paddingVertical: 14,
    borderTopWidth: 1,
    borderTopColor: COLORS.line,
    backgroundColor: COLORS.goldSoft,
  },
  seeAllText: { flexShrink: 1, fontSize: 13, fontWeight: "700", color: COLORS.goldDark },
  suggestEmpty: { alignItems: "center", paddingHorizontal: 16, paddingVertical: 24 },
  emptyIcon: {
    height: 52,
    width: 52,
    borderRadius: 26,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: COLORS.goldSoft,
    marginBottom: 10,
  },
  suggestEmptyTitle: { fontSize: 14, fontWeight: "700", color: COLORS.ink },
  suggestEmptySub: { marginTop: 4, fontSize: 12, color: COLORS.muted, textAlign: "center" },

  bottomNav: {
    flexDirection: "row",
    width: "100%",
    borderTopLeftRadius: 22,
    borderTopRightRadius: 22,
    borderTopWidth: 1,
    borderTopColor: COLORS.line,
    backgroundColor: "#fff",
    paddingHorizontal: 6,
    paddingTop: 10,
    shadowColor: COLORS.ink,
    shadowOpacity: 0.08,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: -4 },
    elevation: 14,
  },
  navItem: {
    flex: 1,
    minWidth: 0,
    flexDirection: "column",
    alignItems: "center",
    justifyContent: "center",
    gap: 4,
    paddingHorizontal: 4,
    paddingVertical: 2,
    borderRadius: 14,
  },
  navIcon: {
    height: 32,
    width: 56,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 16,
  },
  navIconActive: { backgroundColor: COLORS.goldSoft },
  navLabel: { fontSize: 11, fontWeight: "500" },
  navLabelActive: { fontWeight: "800" },
});