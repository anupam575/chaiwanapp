import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  Animated,
  BackHandler,
  Dimensions,
  Image,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from "react-native";
import { Feather } from "@expo/vector-icons";
import { Link, useRouter, usePathname } from "expo-router";
import { useDispatch, useSelector } from "react-redux";
import Toast from "react-native-toast-message";
import API, { createAbortController } from "../utils/axiosInstance";
import { clearUser } from "../redux/slices/authSlice";

// ---------------------------------------------------------------------------
// Config
// ---------------------------------------------------------------------------

const API_BASE = "http://localhost:4000";

// Fallback destination when a category node has no usable href
// (missing/undefined slug from backend). Prevents navigating to
// "/Website/category/undefined" or to `null`.
const CATEGORY_FALLBACK_HREF = "/Website/categories";

const { width: SCREEN_WIDTH } = Dimensions.get("window");
const DRAWER_WIDTH = Math.min(SCREEN_WIDTH * 0.88, 365);

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

type NavIconType = "user" | "orders" | "help" | "signin" | "admin";

// Maps our semantic icon names -> Feather icon names (from @expo/vector-icons)
const FEATHER_ICON_MAP: Record<NavIconType, keyof typeof Feather.glyphMap> = {
  user: "user",
  orders: "package",
  help: "help-circle",
  signin: "log-in",
  admin: "shield",
};

type NavItem = {
  id?: string;
  href?: string | null;
  label: string;
  icon?: NavIconType;
  thumbnail?: string;
  action?: "logout";
  children?: NavItem[];
  hrefIsFallback?: boolean;
};

type NavSection = {
  title: string;
  items: NavItem[];
};

type SubmenuLevel = {
  title: string;
  items: NavItem[];
};

// ---------------------------------------------------------------------------
// Helpers (same sanitation logic as the web version)
// ---------------------------------------------------------------------------

/**
 * A category href is only "safe" if it's a non-empty string and does
 * not contain the literal "undefined"/"null" segment that could show
 * up if `cat.slug` is missing in the DB.
 */
function getSafeHref(href: unknown): string | null {
  if (typeof href !== "string" || href.trim() === "") return null;
  if (href.includes("undefined") || href.includes("null")) return null;
  return href;
}

/**
 * Recursively sanitizes the category tree returned by
 * GET /category/tree so the UI never renders/navigates to a broken
 * link, at any depth.
 */
function sanitizeCategoryTree(nodes: unknown): NavItem[] {
  if (!Array.isArray(nodes)) return [];

  return nodes
    .filter((node) => node && typeof node === "object")
    .map((node: any) => {
      const safeHref = getSafeHref(node.href) || CATEGORY_FALLBACK_HREF;
      const children = Array.isArray(node.children)
        ? sanitizeCategoryTree(node.children)
        : undefined;

      return {
        ...node,
        href: safeHref,
        hrefIsFallback: !getSafeHref(node.href),
        ...(children && children.length > 0 ? { children } : {}),
      } as NavItem;
    });
}

function normalizePath(path: string = ""): string {
  if (path === "/") return "/";
  return path.replace(/\/+$/, "");
}

// ---------------------------------------------------------------------------
// Component
// ---------------------------------------------------------------------------

export default function Navbar() {
  const pathname = usePathname();
  const router = useRouter();
  const dispatch = useDispatch();

  const { user, isAuthenticated, authChecked, loading } = useSelector(
    (state: any) => state.auth
  );

  const [isOpen, setIsOpen] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);

  // Stack of submenu levels so category trees of ANY depth work,
  // not just 2 levels. Top of stack (last item) is what's shown;
  // popping it is the "back" button.
  const [submenuStack, setSubmenuStack] = useState<SubmenuLevel[]>([]);
  const activeSubmenu =
    submenuStack.length > 0 ? submenuStack[submenuStack.length - 1] : null;

  // ---- Dynamic categories state ----
  const [categoryItems, setCategoryItems] = useState<NavItem[]>([]);
  const [categoriesLoading, setCategoriesLoading] = useState(true);
  const [categoriesError, setCategoriesError] = useState(false);

  // Slide-in animation (drawer comes from the left)
  const translateX = useRef(new Animated.Value(-(DRAWER_WIDTH + 64))).current;
  const overlayOpacity = useRef(new Animated.Value(0)).current;

  const authPending = !authChecked || loading;
  const isAdmin = isAuthenticated && user?.role?.role_key === "admin";

  const avatarUrl = useMemo(() => {
    if (!isAuthenticated || !user?.avatar?.url) return null;
    const base = API_BASE.replace(/\/+$/, "");
    const path = user.avatar.url.startsWith("/")
      ? user.avatar.url
      : `/${user.avatar.url}`;
    return `${base}${path}`;
  }, [isAuthenticated, user?.avatar?.url]);

  const hasRealAvatar = isAuthenticated && Boolean(user?.avatar?.url);
  const [avatarFailed, setAvatarFailed] = useState(false);

  const displayName = useMemo(() => {
    if (!isAuthenticated) return "sign in";
    return user?.name?.trim() || "User";
  }, [isAuthenticated, user?.name]);

  const displayInitial = useMemo(() => {
    const trimmed = user?.name?.trim();
    return trimmed ? trimmed.charAt(0).toUpperCase() : "U";
  }, [user?.name]);

  // ---- Drawer open / close animations ----
  const openDrawer = useCallback(() => {
    setIsOpen(true);
    Animated.parallel([
      Animated.timing(translateX, {
        toValue: 0,
        duration: 260,
        useNativeDriver: true,
      }),
      Animated.timing(overlayOpacity, {
        toValue: 1,
        duration: 260,
        useNativeDriver: true,
      }),
    ]).start();
  }, [translateX, overlayOpacity]);

  const closeDrawer = useCallback(() => {
    Animated.parallel([
      Animated.timing(translateX, {
        toValue: -(DRAWER_WIDTH + 64),
        duration: 220,
        useNativeDriver: true,
      }),
      Animated.timing(overlayOpacity, {
        toValue: 0,
        duration: 220,
        useNativeDriver: true,
      }),
    ]).start(() => {
      setIsOpen(false);
      setSubmenuStack([]);
    });
  }, [translateX, overlayOpacity]);

  const openSubmenu = (title: string, items: NavItem[]) => {
    setSubmenuStack((prev) => [...prev, { title, items }]);
  };

  const goBackSubmenu = () => {
    setSubmenuStack((prev) => prev.slice(0, -1));
  };

  // Android hardware back button: close submenu, then drawer.
  useEffect(() => {
    if (!isOpen) return;
    const sub = BackHandler.addEventListener("hardwareBackPress", () => {
      if (activeSubmenu) {
        goBackSubmenu();
        return true;
      }
      closeDrawer();
      return true;
    });
    return () => sub.remove();
  }, [isOpen, activeSubmenu, closeDrawer]);

  // Close drawer whenever the route changes.
  useEffect(() => {
    if (isOpen) closeDrawer();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pathname]);

  // ---- Real logout: backend call + redux clear + redirect ----
  const handleLogout = async () => {
    if (loggingOut) return;

    try {
      setLoggingOut(true);
      await API.post("/logout");

      dispatch(clearUser());
      Toast.show({ type: "success", text1: "✅ Logged out successfully" });

      closeDrawer();
      router.push("/");
    } catch (error: any) {
      Toast.show({
        type: "error",
        text1: error?.response?.data?.message || "Logout failed, please try again.",
      });
    } finally {
      setLoggingOut(false);
    }
  };

  // ---- Help & Settings block depends on auth state ----
  const helpSettingsSection: NavSection = useMemo(
    () => ({
      title: "Help & Settings",
      items: isAuthenticated
        ? [
            { href: "/Website/profile", label: "Your Account", icon: "user" },
            { href: "/Website/my-orders", label: "Your Orders", icon: "orders" },
            ...(isAdmin
              ? [
                  {
                    href: "/admin/dashboard",
                    label: "Admin Dashboard",
                    icon: "admin" as NavIconType,
                  },
                ]
              : []),
            { href: "/Website/contact", label: "Customer Service", icon: "help" },
            { action: "logout", label: "Sign Out", icon: "signin" },
          ]
        : [
            { href: "/Website/contact", label: "Customer Service", icon: "help" },
            { href: "/Website/auth", label: "Sign In", icon: "signin" },
          ],
    }),
    [isAuthenticated, isAdmin]
  );

  const currentPath = normalizePath(pathname);

  const isActive = (href?: string | null) => {
    if (!href) return false;
    const normalizedHref = normalizePath(href);
    return (
      currentPath === normalizedHref ||
      currentPath.startsWith(`${normalizedHref}/`)
    );
  };

  // ---- Fetch dynamic categories from backend ----
  useEffect(() => {
    let isMounted = true;
    const controller = createAbortController();

    const fetchCategories = async () => {
      try {
        setCategoriesLoading(true);
        setCategoriesError(false);

        const { data: json } = await API.get("/category/tree", {
          signal: controller.signal,
        });

        if (isMounted && json?.success) {
          const sanitized = sanitizeCategoryTree(json.data || []);

          setCategoryItems([
            ...sanitized,
            {
              id: "see-all-categories",
              label: "See all categories",
              children: sanitized,
            },
          ]);
        } else if (isMounted) {
          setCategoriesError(true);
        }
      } catch (err: any) {
        if (err?.isCancelled) return;
        console.error("Failed to load categories for navbar:", err?.message || err);
        if (isMounted) setCategoriesError(true);
      } finally {
        if (isMounted) setCategoriesLoading(false);
      }
    };

    fetchCategories();

    return () => {
      isMounted = false;
      controller.abort();
    };
  }, []);

  const NAV_SECTIONS: NavSection[] = useMemo(() => {
    const sections: NavSection[] = [];

    if (!categoriesLoading && !categoriesError && categoryItems.length > 0) {
      sections.push({ title: "Shop by Category", items: categoryItems });
    }

    return [...sections, helpSettingsSection];
  }, [categoryItems, categoriesLoading, categoriesError, helpSettingsSection]);

  // -------------------------------------------------------------------------
  // Row renderer — shared by top-level sections AND every submenu level.
  //  - action === "logout" -> pressable, calls handleLogout
  //  - has children        -> pressable, pushes a new submenu level
  //  - no children          -> Link, navigates + closes drawer
  // -------------------------------------------------------------------------
  const renderNavItem = (item: NavItem, key: string) => {
    const hasChildren = Boolean(item.children?.length);
    const isLogoutAction = item.action === "logout";
    const active =
      isActive(item.href) || item.children?.some((child) => isActive(child.href));

    const rowStyle = [styles.row, active && styles.rowActive];
    const labelStyle = [styles.rowLabel, active && styles.rowLabelActive];
    // expo-router's <Link asChild> clones its direct child and requires a
    // flat style object (an array style prop throws "You are passing an
    // array of styles to a child of <Slot>"). Flatten before handing it
    // to the TouchableOpacity that sits directly inside <Link asChild>.
    const flatRowStyle = StyleSheet.flatten(rowStyle);
    const flatLabelStyle = StyleSheet.flatten(labelStyle);

    if (isLogoutAction) {
      return (
        <TouchableOpacity
          key={key}
          onPress={handleLogout}
          disabled={loggingOut}
          activeOpacity={0.6}
          style={[rowStyle, loggingOut && styles.rowDisabled]}
        >
          <View style={styles.rowIcon}>
            <MenuItemIcon type={item.icon} color="#565959" />
          </View>
          <Text style={labelStyle}>
            {loggingOut ? "Signing out..." : item.label}
          </Text>
        </TouchableOpacity>
      );
    }

    if (hasChildren) {
      return (
        <TouchableOpacity
          key={key}
          onPress={() => openSubmenu(item.label, item.children as NavItem[])}
          activeOpacity={0.6}
          style={rowStyle}
        >
          {item.thumbnail ? (
            <Image source={{ uri: item.thumbnail }} style={styles.thumbnail} />
          ) : null}
          <Text style={[labelStyle, styles.flex1]}>{item.label}</Text>
          <Feather name="chevron-right" size={18} color="#879596" />
        </TouchableOpacity>
      );
    }

    return (
      <Link key={key} href={(item.href || CATEGORY_FALLBACK_HREF) as any} asChild>
        <TouchableOpacity onPress={closeDrawer} activeOpacity={0.6} style={flatRowStyle}>
          {item.icon ? (
            <View style={styles.rowIcon}>
              <MenuItemIcon type={item.icon} color="#565959" />
            </View>
          ) : null}
          {item.thumbnail && !item.icon ? (
            <Image source={{ uri: item.thumbnail }} style={styles.thumbnail} />
          ) : null}
          <Text style={StyleSheet.flatten([flatLabelStyle, styles.flex1])}>
            {item.label}
          </Text>
          <Feather name="chevron-right" size={18} color="#879596" />
        </TouchableOpacity>
      </Link>
    );
  };

  return (
    <>
      {/* ALL MENU BUTTON — sits in the parent header/top bar */}
      <TouchableOpacity
        onPress={openDrawer}
        accessibilityLabel="Open all categories menu"
        activeOpacity={0.7}
        style={styles.menuButton}
      >
        <Feather name="menu" size={20} color="#fff" />
        <Text style={styles.menuButtonLabel}>All</Text>
      </TouchableOpacity>

      <Modal
        visible={isOpen}
        transparent
        animationType="none"
        onRequestClose={closeDrawer}
        statusBarTranslucent
      >
        {/* OVERLAY */}
        <Animated.View style={[styles.overlay, { opacity: overlayOpacity }]}>
          <Pressable style={StyleSheet.absoluteFill} onPress={closeDrawer} />
        </Animated.View>

        {/* DRAWER */}
        <Animated.View
          style={[
            styles.drawer,
            { width: DRAWER_WIDTH, transform: [{ translateX }] },
          ]}
        >
          {/* HEADER */}
          <View style={styles.header}>
            {activeSubmenu && (
              <TouchableOpacity
                onPress={goBackSubmenu}
                accessibilityLabel="Back to previous menu"
                style={styles.backButton}
              >
                <Feather name="arrow-left" size={21} color="#fff" />
              </TouchableOpacity>
            )}

            {!activeSubmenu ? (
              authPending ? (
                <View style={styles.headerSkeletonRow}>
                  <View style={styles.avatarSkeleton} />
                  <View style={styles.nameSkeleton} />
                </View>
              ) : (
                <Link
                  href={(isAuthenticated ? "/Website/profile" : "/Website/auth") as any}
                  asChild
                >
                  <TouchableOpacity
                    onPress={closeDrawer}
                    style={styles.headerUserRow}
                    activeOpacity={0.7}
                  >
                    {isAuthenticated && hasRealAvatar && !avatarFailed && avatarUrl ? (
                      <Image
                        source={{ uri: avatarUrl }}
                        onError={() => setAvatarFailed(true)}
                        style={styles.avatarImage}
                      />
                    ) : isAuthenticated ? (
                      <View style={styles.avatarInitialCircle}>
                        <Text style={styles.avatarInitialText}>
                          {displayInitial}
                        </Text>
                      </View>
                    ) : (
                      <View style={styles.avatarInitialCircle}>
                        <Feather name="user" size={22} color="#fff" />
                      </View>
                    )}

                    <Text style={styles.headerGreeting} numberOfLines={1}>
                      Hello, {displayName}
                      {isAdmin && <Text style={styles.adminBadge}>  ADMIN</Text>}
                    </Text>
                  </TouchableOpacity>
                </Link>
              )
            ) : (
              <View style={styles.flex1}>
                <Text style={styles.browseLabel}>Browse</Text>
                <Text style={styles.submenuTitle} numberOfLines={1}>
                  {activeSubmenu.title}
                </Text>
              </View>
            )}

            <TouchableOpacity
              onPress={closeDrawer}
              accessibilityLabel="Close menu"
              style={styles.closeButton}
            >
              <Feather name="x" size={22} color="#fff" />
            </TouchableOpacity>
          </View>

          {/* CONTENT */}
          <ScrollView
            style={styles.content}
            contentContainerStyle={{ paddingBottom: 24 }}
            showsVerticalScrollIndicator={false}
          >
            {!activeSubmenu ? (
              <>
                {NAV_SECTIONS.map((section, sectionIndex) => (
                  <View
                    key={`${section.title}-${sectionIndex}`}
                    style={styles.section}
                  >
                    <Text style={styles.sectionTitle}>{section.title}</Text>
                    <View>
                      {section.items.map((item, itemIndex) =>
                        renderNavItem(
                          item,
                          item.id ?? `${section.title}-${item.label}-${itemIndex}`
                        )
                      )}
                    </View>
                  </View>
                ))}

                {categoriesLoading && (
                  <View style={styles.section}>
                    <View style={styles.skeletonLine} />
                    {[1, 2, 3, 4].map((n) => (
                      <View key={n} style={styles.skeletonRow} />
                    ))}
                  </View>
                )}

                {categoriesError && (
                  <View style={[styles.section, styles.errorSection]}>
                    <Text style={styles.errorText}>
                      Couldn't load categories. Please check your connection
                      and try again.
                    </Text>
                  </View>
                )}

                <Text style={styles.footerText}>
                  © 2026 Your Store. All rights reserved.
                </Text>
              </>
            ) : (
              <View style={{ paddingTop: 4 }}>
                <View style={styles.submenuHeaderRow}>
                  <Text style={styles.submenuHeaderTitle}>
                    {activeSubmenu.title}
                  </Text>
                </View>
                <View style={{ paddingVertical: 8 }}>
                  {activeSubmenu.items.map((item, index) =>
                    renderNavItem(
                      item,
                      item.id ?? `${activeSubmenu.title}-${item.label}-${index}`
                    )
                  )}
                </View>
              </View>
            )}
          </ScrollView>
        </Animated.View>
      </Modal>
    </>
  );
}

function MenuItemIcon({ type, color }: { type?: NavIconType; color: string }) {
  if (!type) return null;
  return <Feather name={FEATHER_ICON_MAP[type]} size={20} color={color} />;
}

// ---------------------------------------------------------------------------
// Styles
// ---------------------------------------------------------------------------

const styles = StyleSheet.create({
  flex1: { flex: 1 },

  menuButton: {
    height: 40,
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingHorizontal: 8,
    borderRadius: 2,
    borderWidth: 1,
    borderColor: "transparent",
  },
  menuButtonLabel: { color: "#fff", fontSize: 14, fontWeight: "700" },

  overlay: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: "rgba(0,0,0,0.65)",
  },

  drawer: {
    position: "absolute",
    top: 0,
    bottom: 0,
    left: 0,
    backgroundColor: "#fff",
    shadowColor: "#000",
    shadowOpacity: 0.3,
    shadowOffset: { width: 8, height: 0 },
    shadowRadius: 28,
    elevation: 16,
  },

  header: {
    minHeight: 60,
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "#232f3e",
    paddingHorizontal: 16,
    paddingRight: 12,
    paddingTop: 44, // safe-area allowance; wrap in SafeAreaView in real app
  },
  backButton: {
    marginRight: 10,
    height: 36,
    width: 36,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 2,
  },
  closeButton: {
    marginLeft: 10,
    height: 40,
    width: 40,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 2,
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.4)",
  },
  headerSkeletonRow: { flexDirection: "row", alignItems: "center", gap: 12, flex: 1 },
  avatarSkeleton: {
    height: 36, width: 36, borderRadius: 18, backgroundColor: "rgba(255,255,255,0.2)",
  },
  nameSkeleton: {
    height: 16, width: 112, borderRadius: 4, backgroundColor: "rgba(255,255,255,0.2)",
  },
  headerUserRow: { flexDirection: "row", alignItems: "center", gap: 12, flex: 1 },
  avatarImage: {
    height: 36, width: 36, borderRadius: 18, borderWidth: 2, borderColor: "#fff",
  },
  avatarInitialCircle: {
    height: 36, width: 36, borderRadius: 18, borderWidth: 2, borderColor: "#fff",
    alignItems: "center", justifyContent: "center", backgroundColor: "rgba(255,255,255,0.1)",
  },
  avatarInitialText: { color: "#fff", fontSize: 15, fontWeight: "700" },
  headerGreeting: { flex: 1, color: "#fff", fontSize: 20, fontWeight: "700" },
  adminBadge: { color: "#f0c14b", fontSize: 11, fontWeight: "700" },
  browseLabel: { color: "rgba(255,255,255,0.7)", fontSize: 11, fontWeight: "600", textTransform: "uppercase" },
  submenuTitle: { color: "#fff", fontSize: 18, fontWeight: "700" },

  content: { flex: 1, backgroundColor: "#fff" },

  section: { borderBottomWidth: 1, borderBottomColor: "#d5dbdb", paddingVertical: 16 },
  sectionTitle: { paddingHorizontal: 32, paddingBottom: 8, fontSize: 18, fontWeight: "700", color: "#111820" },

  row: {
    minHeight: 46,
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingHorizontal: 32,
    paddingVertical: 12,
  },
  rowActive: { backgroundColor: "#eaeded" },
  rowDisabled: { opacity: 0.6 },
  rowIcon: { height: 20, width: 20, alignItems: "center", justifyContent: "center" },
  rowLabel: { fontSize: 14, color: "#111820" },
  rowLabelActive: { fontWeight: "700" },
  thumbnail: { height: 20, width: 20, borderRadius: 3 },

  skeletonLine: { marginHorizontal: 32, marginBottom: 12, height: 16, width: 128, borderRadius: 4, backgroundColor: "#eaeded" },
  skeletonRow: { marginHorizontal: 32, marginVertical: 12, height: 14, width: "66%", borderRadius: 4, backgroundColor: "#eaeded" },

  errorSection: { paddingHorizontal: 32 },
  errorText: { fontSize: 13, color: "#c40000" },

  footerText: { paddingHorizontal: 32, paddingVertical: 20, fontSize: 11, color: "#565959" },

  submenuHeaderRow: { borderBottomWidth: 1, borderBottomColor: "#d5dbdb", paddingHorizontal: 32, paddingBottom: 16 },
  submenuHeaderTitle: { fontSize: 20, fontWeight: "700", color: "#111820" },
});
