import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  View,
  Text,
  Image,
  ScrollView,
  Pressable,
  Modal,
  StyleSheet,
  ActivityIndicator,
  Animated,
  Easing,
  Platform,
  RefreshControl,
  StatusBar,
  useColorScheme,
  type StyleProp,
  type ViewStyle,
} from "react-native";
import { useRouter } from "expo-router";
import { useDispatch, useSelector } from "react-redux";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Ionicons, MaterialCommunityIcons } from "@expo/vector-icons";
import AsyncStorage from "@react-native-async-storage/async-storage";

import UpdateProfile from "../../components/Signup/UpdateProfile";
import LogoutButton from "../../components/Signup/LogoutButton";
import API from "../../utils/axiosInstance";
import { fetchCart } from "@/redux/slices/cartSlice";
import { fetchAddresses } from "@/redux/slices/addressSlice";
import { fetchWishlist } from "@/redux/slices/wishlistSlice";

/* =========================================================
   CONFIG
========================================================= */

// .env: EXPO_PUBLIC_API_URL=https://ecomapi.disgenservices.in/api/v1
const API_URL = (process.env.EXPO_PUBLIC_API_URL ?? "").replace(/\/+$/, "");
// Images server root se aati hain (/api/v1 ke bina)
const IMAGE_BASE = API_URL.replace(/\/api\/v1$/, "");

// Back karne ko koi screen na ho, ya user logged out ho to yahan jao:
// src/app/(app)/(tabs)/index.tsx
const HOME_ROUTE = "/(app)/(tabs)";

// Status bar ke neeche extra gap
const TOP_GAP = 8;

// Sabse neeche extra jagah, taaki Logout button system nav bar ke peeche na chhupe
const BOTTOM_EXTRA = 100;
const MIN_BOTTOM_INSET = 24;

const THEME_STORAGE_KEY = "@chaiwan/theme-mode";

/* =========================================================
   THEME (isi file ke andar: light / dark / system)
========================================================= */

type ThemeMode = "light" | "dark" | "system";

type Palette = {
  gold: string;
  goldDark: string;
  goldSoft: string;
  goldLine: string;
  black: string;
  bg: string;
  card: string;
  header: string;
  border: string;
  borderSoft: string;
  ink: string;
  body: string;
  muted: string;
  faint: string;
  red: string;
  redSoft: string;
  amber: string;
  amberSoft: string;
  ok: string;
  btn: string;
  btnText: string;
  helpBg: string;
  infoBg: string;
  chip: string;
  skeleton: string;
  skeletonCard: string;
  overlay: string;
  shadow: string;
};

// Chai-Wan logo palette: white + black + gold
const lightTheme: Palette = {
  gold: "#c2912a",
  goldDark: "#9a7019",
  goldSoft: "#fbf4e3",
  goldLine: "#ecd9a8",
  black: "#111111",
  bg: "#faf8f4",
  card: "#ffffff",
  header: "#ffffff",
  border: "#ebe7df",
  borderSoft: "#f3f0e9",
  ink: "#16140f",
  body: "#403c33",
  muted: "#756f62",
  faint: "#a39c8c",
  red: "#d93a3a",
  redSoft: "#fdeeee",
  amber: "#d97706",
  amberSoft: "#fff6e8",
  ok: "#2f9e44",
  btn: "#111111",
  btnText: "#ffffff",
  helpBg: "#111111",
  infoBg: "#fdf9ee",
  chip: "#f3f0e9",
  skeleton: "#ece8df",
  skeletonCard: "#eeeae1",
  overlay: "rgba(17,17,17,0.78)",
  shadow: "#2b2210",
};

const darkTheme: Palette = {
  gold: "#d4a437",
  goldDark: "#e3b85a",
  goldSoft: "#2a2415",
  goldLine: "#4a3d1c",
  black: "#000000",
  bg: "#0f0e0c",
  card: "#1a1814",
  header: "#14120f",
  border: "#2a2620",
  borderSoft: "#24211b",
  ink: "#f5f1e8",
  body: "#d2ccbd",
  muted: "#a39c8c",
  faint: "#756f62",
  red: "#ef5350",
  redSoft: "#2e1a1a",
  amber: "#f59e0b",
  amberSoft: "#2e2212",
  ok: "#4caf63",
  btn: "#d4a437",
  btnText: "#111111",
  helpBg: "#1f1b14",
  infoBg: "#211c11",
  chip: "#2a2620",
  skeleton: "#26221b",
  skeletonCard: "#1f1c16",
  overlay: "rgba(0,0,0,0.85)",
  shadow: "#000000",
};

type ThemeCtxValue = {
  mode: ThemeMode;
  isDark: boolean;
  colors: Palette;
  setMode: (m: ThemeMode) => void;
};

const ThemeCtx = createContext<ThemeCtxValue>({
  mode: "system",
  isDark: false,
  colors: lightTheme,
  setMode: () => {},
});

const useTheme = () => useContext(ThemeCtx);

const THEME_OPTIONS: {
  key: ThemeMode;
  label: string;
  icon: React.ComponentProps<typeof Ionicons>["name"];
}[] = [
  { key: "light", label: "Light", icon: "sunny-outline" },
  { key: "dark", label: "Dark", icon: "moon-outline" },
  { key: "system", label: "System", icon: "phone-portrait-outline" },
];

const resolveUrl = (raw?: string): string => {
  if (!raw || typeof raw !== "string") return "";
  const value = raw.trim().replace(/\\/g, "/").replace(/ /g, "%20");
  if (!value) return "";
  if (/^(https?:|data:|file:)/i.test(value)) return value;
  return `${IMAGE_BASE}${value.startsWith("/") ? "" : "/"}${value}`;
};

/* =========================================================
   MENU
========================================================= */

type IconKey = "orders" | "address" | "wishlist" | "payment" | "business" | "returns";

type AccountCard = {
  title: string;
  description: string;
  href: string;
  icon: IconKey;
};

// Orders ka route header / bottom nav jaisa: /my-orders
const ORDERS_ROUTE = "/my-orders";

const accountCards: AccountCard[] = [
  { title: "Your Orders", description: "Track, return, cancel or buy again", href: ORDERS_ROUTE, icon: "orders" },
  { title: "Your Addresses", description: "Manage delivery addresses", href: "/address", icon: "address" },
  { title: "Your Wishlist", description: "Products saved for later", href: "/wishlist", icon: "wishlist" },
  { title: "Payment Options", description: "Cards, UPI and preferences", href: "/payment-options", icon: "payment" },
  { title: "Business Account", description: "GST invoices and bulk pricing", href: "/business-account", icon: "business" },
  { title: "Returns & Refunds", description: "Return status and refund details", href: `${ORDERS_ROUTE}?tab=returns`, icon: "returns" },
];

const ICON_MAP: Record<IconKey, { lib: "ion" | "mci"; name: any }> = {
  orders: { lib: "mci", name: "package-variant-closed" },
  address: { lib: "ion", name: "location" },
  wishlist: { lib: "ion", name: "heart" },
  payment: { lib: "ion", name: "card" },
  business: { lib: "mci", name: "briefcase" },
  returns: { lib: "mci", name: "keyboard-return" },
};

/* =========================================================
   HELPERS
========================================================= */

const formatDate = (value?: string | number | Date) => {
  if (!value) return "Not available";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "Not available";
  return date.toLocaleDateString("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
};

const getInitials = (name?: string) => {
  if (!name) return "U";
  return name
    .trim()
    .split(/\s+/)
    .map((part) => part[0]?.toUpperCase())
    .slice(0, 2)
    .join("");
};

/** Fade + slide-up on mount (staggered with `delay`). */
function FadeInUp({
  children,
  delay = 0,
  style,
}: {
  children: React.ReactNode;
  delay?: number;
  style?: StyleProp<ViewStyle>;
}) {
  const v = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    Animated.timing(v, {
      toValue: 1,
      duration: 480,
      delay,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: true,
    }).start();
  }, [v, delay]);

  return (
    <Animated.View
      style={[
        style,
        {
          opacity: v,
          transform: [{ translateY: v.interpolate({ inputRange: [0, 1], outputRange: [22, 0] }) }],
        },
      ]}
    >
      {children}
    </Animated.View>
  );
}

/* =========================================================
   STYLES (light + dark dono ek baar mein bante hain)
========================================================= */

const createStyles = (c: Palette) =>
  StyleSheet.create({
    root: { flex: 1, backgroundColor: c.bg },

    /* decorative circles (soft gold) */
    circleA: {
      position: "absolute",
      top: -70,
      right: -50,
      width: 210,
      height: 210,
      borderRadius: 105,
      backgroundColor: "rgba(194,145,42,0.10)",
    },
    circleB: {
      position: "absolute",
      bottom: -80,
      left: -50,
      width: 190,
      height: 190,
      borderRadius: 95,
      backgroundColor: "rgba(194,145,42,0.07)",
    },

    /* back button */
    backBtn: {
      width: 40,
      height: 40,
      borderRadius: 20,
      alignItems: "center",
      justifyContent: "center",
      backgroundColor: c.chip,
      borderWidth: 1,
      borderColor: c.border,
    },
    backBtnPressed: { backgroundColor: c.goldSoft, borderColor: c.goldLine },

    /* header */
    header: {
      backgroundColor: c.header,
      paddingHorizontal: 18,
      paddingBottom: 26,
      borderBottomLeftRadius: 32,
      borderBottomRightRadius: 32,
      borderBottomWidth: 1,
      borderColor: c.border,
      overflow: "hidden",
    },
    headerTop: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
    headerLeft: { flexDirection: "row", alignItems: "center", gap: 12, flexShrink: 1 },
    headerLabel: { fontSize: 13, fontWeight: "800", letterSpacing: 1.2, textTransform: "uppercase", color: c.goldDark },
    headerEdit: {
      flexDirection: "row",
      alignItems: "center",
      gap: 6,
      paddingHorizontal: 12,
      paddingVertical: 7,
      borderRadius: 999,
      backgroundColor: c.btn,
    },
    headerEditText: { fontSize: 12, fontWeight: "800", color: c.btnText },

    userRow: { marginTop: 18, flexDirection: "row", alignItems: "center", gap: 16 },
    avatarButton: {
      width: 80,
      height: 80,
      borderRadius: 40,
      backgroundColor: c.black,
      alignItems: "center",
      justifyContent: "center",
      overflow: "hidden",
      borderWidth: 3,
      borderColor: c.gold,
    },
    avatarImage: { width: "100%", height: "100%" },
    avatarInitials: { color: c.gold, fontSize: 28, fontWeight: "800" },
    cameraBadge: {
      position: "absolute",
      right: -2,
      bottom: -2,
      width: 28,
      height: 28,
      borderRadius: 14,
      backgroundColor: c.gold,
      borderWidth: 2,
      borderColor: c.header,
      alignItems: "center",
      justifyContent: "center",
      shadowColor: "#000",
      shadowOffset: { width: 0, height: 2 },
      shadowOpacity: 0.2,
      shadowRadius: 3,
      elevation: 4,
    },
    userName: { fontSize: 22, fontWeight: "800", color: c.ink, letterSpacing: -0.3 },
    userSub: { marginTop: 2, fontSize: 13, color: c.muted },
    pillRow: { marginTop: 10, flexDirection: "row", flexWrap: "wrap", gap: 8 },
    headerPill: {
      flexDirection: "row",
      alignItems: "center",
      gap: 5,
      paddingHorizontal: 10,
      paddingVertical: 4,
      borderRadius: 999,
      backgroundColor: c.goldSoft,
      borderWidth: 1,
      borderColor: c.goldLine,
    },
    headerPillText: { fontSize: 11, fontWeight: "800", color: c.goldDark },
    statusDot: { width: 7, height: 7, borderRadius: 4 },

    body: { paddingHorizontal: 16, paddingTop: 16, gap: 6 },

    /* stats */
    statsCard: {
      flexDirection: "row",
      backgroundColor: c.card,
      borderRadius: 20,
      borderWidth: 1,
      borderColor: c.border,
      paddingVertical: 14,
      shadowColor: c.shadow,
      shadowOffset: { width: 0, height: 6 },
      shadowOpacity: 0.06,
      shadowRadius: 12,
      elevation: 3,
    },
    statItem: { flex: 1, alignItems: "center", gap: 3 },
    statValue: { marginTop: 2, fontSize: 20, fontWeight: "800", color: c.ink },
    statLabel: { fontSize: 11, fontWeight: "700", color: c.muted },
    statDivider: { width: 1, marginVertical: 4, backgroundColor: c.borderSoft },

    /* sections */
    sectionTitleWrap: { marginTop: 18, marginBottom: 10, paddingHorizontal: 2 },
    sectionTitle: { fontSize: 17, fontWeight: "800", color: c.ink, letterSpacing: -0.2 },
    sectionSubtitle: { marginTop: 2, fontSize: 12, color: c.muted },

    card: {
      backgroundColor: c.card,
      borderRadius: 20,
      borderWidth: 1,
      borderColor: c.border,
      paddingHorizontal: 16,
      paddingVertical: 4,
    },
    rowBorder: { borderBottomWidth: 1, borderBottomColor: c.borderSoft },

    /* menu */
    menuCard: {
      backgroundColor: c.card,
      borderRadius: 20,
      borderWidth: 1,
      borderColor: c.border,
      overflow: "hidden",
    },
    menuRow: { flexDirection: "row", alignItems: "center", gap: 14, paddingHorizontal: 16, paddingVertical: 14 },
    menuRowBorder: { borderBottomWidth: 1, borderBottomColor: c.borderSoft },
    menuIcon: {
      width: 44,
      height: 44,
      borderRadius: 14,
      alignItems: "center",
      justifyContent: "center",
      backgroundColor: c.goldSoft,
    },
    menuTitle: { fontSize: 15, fontWeight: "800", color: c.ink },
    menuDesc: { marginTop: 2, fontSize: 12, color: c.muted },

    /* appearance */
    segment: {
      marginTop: 12,
      flexDirection: "row",
      padding: 4,
      borderRadius: 16,
      backgroundColor: c.chip,
    },
    segmentItem: {
      flex: 1,
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "center",
      gap: 6,
      paddingVertical: 10,
      borderRadius: 12,
      borderWidth: 1,
      borderColor: "transparent",
    },
    segmentItemActive: { backgroundColor: c.card, borderColor: c.goldLine },
    segmentText: { fontSize: 13, fontWeight: "700", color: c.muted },
    segmentTextActive: { color: c.goldDark, fontWeight: "800" },
    appearanceHint: { marginTop: 10, marginBottom: 12, fontSize: 12, color: c.muted },

    /* details */
    detailRow: { flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 13 },
    detailIcon: { width: 34, height: 34, borderRadius: 11, backgroundColor: c.goldSoft, alignItems: "center", justifyContent: "center" },
    detailLabel: { fontSize: 11, fontWeight: "800", letterSpacing: 0.5, textTransform: "uppercase", color: c.faint },
    detailValue: { marginTop: 2, fontSize: 14, fontWeight: "700", color: c.ink },

    /* security */
    securityRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 12, paddingVertical: 13 },
    securityLabel: { fontSize: 14, color: c.muted },
    securityBadge: { flexShrink: 1, flexDirection: "row", alignItems: "center", gap: 5, borderRadius: 999, paddingHorizontal: 10, paddingVertical: 5 },
    badgeOk: { backgroundColor: c.goldSoft },
    badgeWarn: { backgroundColor: c.amberSoft },
    securityBadgeText: { fontSize: 12, fontWeight: "800" },
    securityButton: {
      marginTop: 6,
      marginBottom: 12,
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "center",
      gap: 8,
      paddingVertical: 12,
      borderRadius: 14,
      borderWidth: 1.5,
      borderColor: c.goldLine,
    },
    securityButtonText: { fontSize: 14, fontWeight: "800", color: c.goldDark },
    infoBox: {
      marginBottom: 14,
      flexDirection: "row",
      alignItems: "flex-start",
      gap: 8,
      padding: 12,
      borderRadius: 14,
      backgroundColor: c.infoBg,
      borderWidth: 1,
      borderColor: c.goldLine,
    },
    infoText: { flex: 1, fontSize: 12, lineHeight: 18, color: c.body },

    /* help */
    helpCard: {
      marginTop: 18,
      flexDirection: "row",
      alignItems: "center",
      gap: 12,
      padding: 16,
      borderRadius: 20,
      backgroundColor: c.helpBg,
      borderWidth: 1,
      borderColor: c.border,
      overflow: "hidden",
    },
    helpIcon: { width: 48, height: 48, borderRadius: 16, backgroundColor: "rgba(194,145,42,0.18)", alignItems: "center", justifyContent: "center" },
    helpTitle: { fontSize: 16, fontWeight: "800", color: "#fff" },
    helpBody: { marginTop: 2, fontSize: 12, lineHeight: 17, color: "rgba(255,255,255,0.78)" },
    helpBtn: { paddingHorizontal: 14, paddingVertical: 9, borderRadius: 12, backgroundColor: c.gold },
    helpBtnText: { fontSize: 13, fontWeight: "800", color: "#111111" },

    /* sign out */
    signOutCard: {
      marginTop: 14,
      flexDirection: "row",
      alignItems: "center",
      gap: 12,
      padding: 14,
      borderRadius: 20,
      backgroundColor: c.card,
      borderWidth: 1,
      borderColor: c.border,
    },
    signOutIcon: { width: 44, height: 44, borderRadius: 14, backgroundColor: c.redSoft, alignItems: "center", justifyContent: "center" },
    signOutTitle: { fontSize: 15, fontWeight: "800", color: c.ink },
    signOutSubtitle: { marginTop: 2, fontSize: 12, color: c.muted },
    signOutButtonWrap: { flexShrink: 0 },

    /* brand */
    wordmarkText: { fontWeight: "800", letterSpacing: 1.5, color: c.ink },
    wordmarkTag: { marginTop: 4, fontSize: 9, fontWeight: "700", letterSpacing: 2, color: c.muted },
    brandFooter: { marginTop: 26, alignItems: "center", opacity: 0.9 },

    /* editor modal */
    editorRoot: { flex: 1, backgroundColor: c.bg },
    editorHeader: {
      flexDirection: "row",
      alignItems: "center",
      gap: 12,
      borderBottomWidth: 1,
      borderBottomColor: c.border,
      backgroundColor: c.header,
      paddingHorizontal: 16,
      paddingVertical: 14,
    },
    editorIcon: { width: 42, height: 42, borderRadius: 14, backgroundColor: c.goldSoft, alignItems: "center", justifyContent: "center" },
    editorTitle: { fontSize: 18, fontWeight: "800", color: c.ink },
    editorSubtitle: { marginTop: 2, fontSize: 12, color: c.muted },
    editorCloseButton: { width: 36, height: 36, borderRadius: 18, backgroundColor: c.chip, alignItems: "center", justifyContent: "center" },

    /* avatar modal */
    modalBackdrop: { flex: 1, backgroundColor: c.overlay, alignItems: "center", justifyContent: "center", padding: 16 },
    modalCard: { width: "100%", maxWidth: 480, backgroundColor: c.card, borderRadius: 24, padding: 16 },
    modalCloseButton: {
      position: "absolute",
      right: 10,
      top: 10,
      zIndex: 10,
      width: 36,
      height: 36,
      borderRadius: 18,
      backgroundColor: c.card,
      alignItems: "center",
      justifyContent: "center",
      elevation: 4,
      shadowColor: "#000",
      shadowOpacity: 0.15,
      shadowRadius: 4,
    },
    modalImage: { width: "100%", height: 340, borderRadius: 16 },

    /* skeleton */
    skelBar: { height: 16, borderRadius: 8, backgroundColor: c.skeleton },
    skelCard: { height: 150, borderRadius: 20, backgroundColor: c.skeletonCard },
  });

const lightStyles = createStyles(lightTheme);
const darkStyles = createStyles(darkTheme);

const useStyles = () => {
  const { isDark } = useTheme();
  return isDark ? darkStyles : lightStyles;
};

/* =========================================================
   SMALL COMPONENTS
========================================================= */

/** Gol back button — header ke top-left me */
const BackButton = ({ onPress }: { onPress: () => void }) => {
  const { colors } = useTheme();
  const styles = useStyles();
  return (
    <Pressable
      onPress={onPress}
      hitSlop={8}
      accessibilityRole="button"
      accessibilityLabel="Go back"
      style={({ pressed }) => [styles.backBtn, pressed && styles.backBtnPressed]}
    >
      <Ionicons name="arrow-back" size={21} color={colors.ink} />
    </Pressable>
  );
};

/** Logo jaisa wordmark: CHAI (ink) - WAN (gold) */
const Wordmark = ({ size = 26 }: { size?: number }) => {
  const { colors } = useTheme();
  const styles = useStyles();
  return (
    <View style={{ alignItems: "center" }}>
      <Text style={[styles.wordmarkText, { fontSize: size }]}>
        CHAI<Text style={{ color: colors.gold }}>-WAN</Text>
      </Text>
      <Text style={styles.wordmarkTag}>CONNECT  |  SUPPLY  |  GROW</Text>
    </View>
  );
};

const SectionTitle = ({ title, subtitle }: { title: string; subtitle?: string }) => {
  const styles = useStyles();
  return (
    <View style={styles.sectionTitleWrap}>
      <Text style={styles.sectionTitle}>{title}</Text>
      {!!subtitle && <Text style={styles.sectionSubtitle}>{subtitle}</Text>}
    </View>
  );
};

const StatItem = ({
  icon,
  label,
  value,
  onPress,
}: {
  icon: React.ComponentProps<typeof Ionicons>["name"];
  label: string;
  value: number | string;
  onPress: () => void;
}) => {
  const { colors } = useTheme();
  const styles = useStyles();
  return (
    <Pressable
      onPress={onPress}
      style={({ pressed }) => [styles.statItem, pressed && { opacity: 0.6 }]}
      accessibilityRole="button"
      accessibilityLabel={`${label}: ${value}`}
    >
      <Ionicons name={icon} size={18} color={colors.gold} />
      <Text style={styles.statValue}>{value}</Text>
      <Text style={styles.statLabel}>{label}</Text>
    </Pressable>
  );
};

const MenuRow = ({
  card,
  last,
  onPress,
}: {
  card: AccountCard;
  last: boolean;
  onPress: () => void;
}) => {
  const { colors } = useTheme();
  const styles = useStyles();
  const conf = ICON_MAP[card.icon];

  return (
    <Pressable
      onPress={onPress}
      android_ripple={{ color: "rgba(194,145,42,0.12)" }}
      style={({ pressed }) => [
        styles.menuRow,
        !last && styles.menuRowBorder,
        pressed && Platform.OS === "ios" && { backgroundColor: colors.bg },
      ]}
    >
      <View style={styles.menuIcon}>
        {conf.lib === "ion" ? (
          <Ionicons name={conf.name} size={20} color={colors.goldDark} />
        ) : (
          <MaterialCommunityIcons name={conf.name} size={21} color={colors.goldDark} />
        )}
      </View>

      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={styles.menuTitle}>{card.title}</Text>
        <Text style={styles.menuDesc} numberOfLines={1}>
          {card.description}
        </Text>
      </View>

      <Ionicons name="chevron-forward" size={18} color={colors.faint} />
    </Pressable>
  );
};

const DetailRow = ({
  icon,
  label,
  value,
  last,
}: {
  icon: React.ComponentProps<typeof Ionicons>["name"];
  label: string;
  value: string;
  last?: boolean;
}) => {
  const { colors } = useTheme();
  const styles = useStyles();
  return (
    <View style={[styles.detailRow, !last && styles.rowBorder]}>
      <View style={styles.detailIcon}>
        <Ionicons name={icon} size={16} color={colors.goldDark} />
      </View>
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={styles.detailLabel}>{label}</Text>
        <Text style={styles.detailValue} numberOfLines={1}>
          {value}
        </Text>
      </View>
    </View>
  );
};

const SecurityRow = ({
  label,
  value,
  success,
  last,
}: {
  label: string;
  value: string;
  success?: boolean;
  last?: boolean;
}) => {
  const { colors } = useTheme();
  const styles = useStyles();
  return (
    <View style={[styles.securityRow, !last && styles.rowBorder]}>
      <Text style={styles.securityLabel}>{label}</Text>
      <View style={[styles.securityBadge, success ? styles.badgeOk : styles.badgeWarn]}>
        <Ionicons
          name={success ? "checkmark-circle" : "alert-circle"}
          size={12}
          color={success ? colors.gold : colors.amber}
        />
        <Text
          numberOfLines={1}
          style={[styles.securityBadgeText, { color: success ? colors.goldDark : colors.amber }]}
        >
          {value}
        </Text>
      </View>
    </View>
  );
};

const ProfileSkeleton = ({ topPad = 0, onBack }: { topPad?: number; onBack?: () => void }) => {
  const { colors, isDark } = useTheme();
  const styles = useStyles();
  return (
    <View style={styles.root}>
      <StatusBar barStyle={isDark ? "light-content" : "dark-content"} backgroundColor={colors.header} />
      <View style={[styles.header, { paddingTop: topPad + 4, paddingBottom: 40 }]}>
        {!!onBack && (
          <View style={styles.headerLeft}>
            <BackButton onPress={onBack} />
          </View>
        )}
        <View style={styles.userRow}>
          <View style={[styles.avatarButton, { backgroundColor: colors.skeleton, borderColor: colors.border }]} />
          <View style={{ flex: 1, gap: 8 }}>
            <View style={[styles.skelBar, { width: 150 }]} />
            <View style={[styles.skelBar, { width: 110, height: 10 }]} />
          </View>
        </View>
      </View>
      <View style={{ padding: 16, gap: 14 }}>
        <View style={[styles.skelCard, { height: 84 }]} />
        <View style={styles.skelCard} />
        <View style={styles.skelCard} />
      </View>
      <ActivityIndicator style={{ marginTop: 8 }} color={colors.gold} />
    </View>
  );
};

/* =========================================================
   SCREEN
========================================================= */

function ProfileScreen() {
  const router = useRouter();
  const dispatch = useDispatch<any>();
  const insets = useSafeAreaInsets();
  const { colors, isDark, mode, setMode } = useTheme();
  const styles = useStyles();
  const topPad = insets.top + TOP_GAP;
  const bottomPad = Math.max(insets.bottom, MIN_BOTTOM_INSET) + BOTTOM_EXTRA;

  // Back: pichli screen par; peeche kuch na ho (direct open) to Home par
  const handleBack = useCallback(() => {
    if (router.canGoBack()) router.back();
    else router.replace(HOME_ROUTE as any);
  }, [router]);

  const { user, isAuthenticated, authChecked } = useSelector((state: any) => state.auth);

  const cartItems =
    useSelector(
      (state: any) => state.cart?.cart?.items || state.cart?.cartItems || state.cart?.items
    ) || [];
  const cartLoading = useSelector((state: any) => Boolean(state.cart?.loading));

  const wishlistItems =
    useSelector((state: any) => state.wishlist?.items || state.wishlist?.wishlist?.items) || [];
  const wishlistLoading = useSelector((state: any) => Boolean(state.wishlist?.loading));

  const savedAddresses = useSelector((state: any) => state.address?.addresses) || [];
  const addressesLoading = useSelector((state: any) => Boolean(state.address?.loading));

  const [showSecurity, setShowSecurity] = useState(false);
  const [profileEditorOpen, setProfileEditorOpen] = useState(false);
  const [showAvatar, setShowAvatar] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [ordersData, setOrdersData] = useState<{
    userKey: string | null;
    count: number | null;
    loading: boolean;
  }>({ userKey: null, count: null, loading: true });

  const profileUserKey = String(user?.id || user?._id || user?.phoneNumber || "");
  const ordersLoading = ordersData.userKey !== profileUserKey || ordersData.loading;
  const orderCount = ordersLoading ? null : ordersData.count;

  const loggedOut = authChecked && (!isAuthenticated || !user);

  // Logout (ya login na ho) to Account screen kuch dikhaye bina seedha Home par jao
  useEffect(() => {
    if (loggedOut) {
      router.replace(HOME_ROUTE as any);
    }
  }, [loggedOut, router]);

  const loadOrdersCount = useCallback(async () => {
    try {
      const response = await API.get("/orders/me", {
        params: { status: "all", page: 1, limit: 1 },
      });
      const data = response?.data || {};
      const total = data?.counts?.all ?? data?.pagination?.total;
      setOrdersData({
        userKey: profileUserKey,
        count: Number.isFinite(Number(total)) ? Number(total) : 0,
        loading: false,
      });
    } catch {
      setOrdersData({ userKey: profileUserKey, count: null, loading: false });
    }
  }, [profileUserKey]);

  // Cart, addresses, wishlist aur orders count fetch karo
  useEffect(() => {
    if (!authChecked || !isAuthenticated) return;

    dispatch(fetchCart());
    dispatch(fetchAddresses());
    dispatch(fetchWishlist());
    loadOrdersCount();
  }, [authChecked, isAuthenticated, dispatch, loadOrdersCount]);

  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    try {
      await Promise.all([
        dispatch(fetchCart()),
        dispatch(fetchAddresses()),
        dispatch(fetchWishlist()),
        loadOrdersCount(),
      ]);
    } finally {
      setRefreshing(false);
    }
  }, [dispatch, loadOrdersCount]);

  const avatarRaw =
    user?.avatar?.url ||
    user?.avatarUrl ||
    user?.profileImage?.url ||
    (typeof user?.profileImage === "string" ? user.profileImage : "");
  const avatarUrl = resolveUrl(avatarRaw);

  const addressCount = Array.isArray(savedAddresses) ? savedAddresses.length : 0;

  const cartCount = useMemo(
    () =>
      Array.isArray(cartItems)
        ? cartItems.reduce(
            (total: number, item: any) =>
              total + Number(item?.quantity ?? item?.qty ?? item?.count ?? 1),
            0
          )
        : 0,
    [cartItems]
  );

  const wishlistCount = Array.isArray(wishlistItems) ? wishlistItems.length : 0;

  const phone = user?.phone || user?.mobile || user?.phoneNo || user?.phoneNumber || "";

  if (!authChecked) {
    return <ProfileSkeleton topPad={topPad} onBack={handleBack} />;
  }

  // Logged out: koi welcome / sign-in view nahi, bas khali render (redirect upar effect me hota hai)
  if (loggedOut) {
    return <View style={styles.root} />;
  }

  const statusBarEl = (
    <StatusBar barStyle={isDark ? "light-content" : "dark-content"} backgroundColor={colors.header} />
  );

  const accountActive = user?.isActive && !user?.isBlocked;
  const accountStatusLabel = user?.isBlocked ? "Blocked" : user?.isActive ? "Active" : "Inactive";

  return (
    <View style={styles.root}>
      {statusBarEl}

      <ScrollView
        contentContainerStyle={{ paddingBottom: bottomPad }}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={onRefresh}
            tintColor={colors.gold}
            colors={[colors.gold]}
            progressBackgroundColor={colors.card}
            progressViewOffset={Platform.OS === "android" ? topPad : 0}
          />
        }
      >
        {/* ---------- Header ---------- */}
        <View style={[styles.header, { paddingTop: topPad + 4 }]}>
          <View style={styles.circleA} />
          <View style={styles.circleB} />

          <View style={styles.headerTop}>
            <View style={styles.headerLeft}>
              <BackButton onPress={handleBack} />
              <Text style={styles.headerLabel}>My Account</Text>
            </View>

            <Pressable
              onPress={() => setProfileEditorOpen(true)}
              style={styles.headerEdit}
              hitSlop={6}
            >
              <Ionicons name="create-outline" size={15} color={isDark ? colors.btnText : colors.gold} />
              <Text style={styles.headerEditText}>Edit profile</Text>
            </Pressable>
          </View>

          <View style={styles.userRow}>
            <View>
              <Pressable
                onPress={() => (avatarUrl ? setShowAvatar(true) : setProfileEditorOpen(true))}
                style={styles.avatarButton}
                accessibilityLabel="View profile picture"
              >
                {avatarUrl ? (
                  <Image source={{ uri: avatarUrl }} style={styles.avatarImage} />
                ) : (
                  <Text style={styles.avatarInitials}>{getInitials(user?.name)}</Text>
                )}
              </Pressable>

              <Pressable
                onPress={() => setProfileEditorOpen(true)}
                style={styles.cameraBadge}
                hitSlop={6}
              >
                <Ionicons name="camera" size={13} color="#fff" />
              </Pressable>
            </View>

            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={styles.userName} numberOfLines={1}>
                {user?.name || "Customer"}
              </Text>
              <Text style={styles.userSub} numberOfLines={1}>
                {user?.email || (user?.phoneNumber ? `+91 ${user.phoneNumber}` : "Welcome back")}
              </Text>

              <View style={styles.pillRow}>
                <View style={styles.headerPill}>
                  <Ionicons name="checkmark-circle" size={12} color={colors.gold} />
                  <Text style={styles.headerPillText}>Mobile verified</Text>
                </View>
                <View style={styles.headerPill}>
                  <View
                    style={[
                      styles.statusDot,
                      { backgroundColor: accountActive ? colors.ok : colors.red },
                    ]}
                  />
                  <Text style={styles.headerPillText}>{accountStatusLabel}</Text>
                </View>
              </View>
            </View>
          </View>
        </View>

        <View style={styles.body}>
          {/* ---------- Stats strip ---------- */}
          <FadeInUp delay={60}>
            <View style={styles.statsCard}>
              <StatItem
                icon="cube-outline"
                label="Orders"
                value={ordersLoading ? "…" : orderCount ?? "—"}
                onPress={() => router.push(ORDERS_ROUTE as any)}
              />
              <View style={styles.statDivider} />
              <StatItem
                icon="location-outline"
                label="Addresses"
                value={addressesLoading ? "…" : addressCount}
                onPress={() => router.push("/address" as any)}
              />
              <View style={styles.statDivider} />
              <StatItem
                icon="heart-outline"
                label="Wishlist"
                value={wishlistLoading ? "…" : wishlistCount}
                onPress={() => router.push("/wishlist" as any)}
              />
              <View style={styles.statDivider} />
              <StatItem
                icon="cart-outline"
                label="Cart"
                value={cartLoading ? "…" : cartCount}
                onPress={() => router.push("/cart" as any)}
              />
            </View>
          </FadeInUp>

          {/* ---------- Menu ---------- */}
          <FadeInUp delay={140}>
            <SectionTitle title="Account dashboard" subtitle="Quick access to your shopping details" />

            <View style={styles.menuCard}>
              {accountCards.map((card, index) => (
                <MenuRow
                  key={card.title}
                  card={card}
                  last={index === accountCards.length - 1}
                  onPress={() => router.push(card.href as any)}
                />
              ))}
            </View>
          </FadeInUp>

          {/* ---------- Appearance ---------- */}
          <FadeInUp delay={180}>
            <SectionTitle title="Appearance" subtitle="Choose how the app looks" />

            <View style={styles.card}>
              <View style={styles.segment}>
                {THEME_OPTIONS.map((opt) => {
                  const active = mode === opt.key;
                  return (
                    <Pressable
                      key={opt.key}
                      onPress={() => setMode(opt.key)}
                      style={[styles.segmentItem, active && styles.segmentItemActive]}
                      accessibilityRole="button"
                      accessibilityState={{ selected: active }}
                      accessibilityLabel={`${opt.label} theme`}
                    >
                      <Ionicons name={opt.icon} size={16} color={active ? colors.goldDark : colors.muted} />
                      <Text style={[styles.segmentText, active && styles.segmentTextActive]}>{opt.label}</Text>
                    </Pressable>
                  );
                })}
              </View>
              <Text style={styles.appearanceHint}>
                {mode === "system"
                  ? "Phone ki theme setting follow hogi."
                  : mode === "dark"
                  ? "Dark mode hamesha on rahega."
                  : "Light mode hamesha on rahega."}
              </Text>
            </View>
          </FadeInUp>

          {/* ---------- Overview ---------- */}
          <FadeInUp delay={220}>
            <SectionTitle title="Account overview" subtitle="Your saved details at a glance" />

            <View style={styles.card}>
              <DetailRow icon="person-outline" label="Full name" value={user?.name || "Not provided"} />
              <DetailRow icon="mail-outline" label="Email address" value={user?.email || "Not provided"} />
              <DetailRow icon="call-outline" label="Mobile number" value={phone ? `+91 ${phone}` : "Not provided"} />
              <DetailRow
                icon="call-outline"
                label="Alternate mobile"
                value={user?.alternatePhoneNumber ? `+91 ${user.alternatePhoneNumber}` : "Not provided"}
              />
              <DetailRow
                icon="ribbon-outline"
                label="Account type"
                value={user?.role?.role_name || user?.role?.role_key || "Customer"}
              />
              <DetailRow icon="calendar-outline" label="Member since" value={formatDate(user?.createdAt)} />
              <DetailRow
                icon="time-outline"
                label="Last profile update"
                value={formatDate(user?.updatedAt)}
                last
              />
            </View>
          </FadeInUp>

          {/* ---------- Security ---------- */}
          <FadeInUp delay={300}>
            <SectionTitle title="Security checkup" subtitle="Keep your account protected" />

            <View style={styles.card}>
              <SecurityRow label="Sign-in method" value="One-time code" success />
              <SecurityRow
                label="Registered email"
                value={user?.email || "Not provided"}
                success={Boolean(user?.email)}
              />
              <SecurityRow
                label="Mobile number"
                value={user?.phoneNumber ? `+91 ${user.phoneNumber}` : "Not provided"}
                success={Boolean(user?.phoneNumber)}
                last
              />

              <Pressable
                style={({ pressed }) => [styles.securityButton, pressed && { backgroundColor: colors.goldSoft }]}
                onPress={() => setShowSecurity((v) => !v)}
              >
                <Ionicons name="shield-checkmark-outline" size={18} color={colors.goldDark} />
                <Text style={styles.securityButtonText}>Mobile sign-in security</Text>
                <Ionicons name={showSecurity ? "chevron-up" : "chevron-down"} size={16} color={colors.goldDark} />
              </Pressable>

              {showSecurity && (
                <View style={styles.infoBox}>
                  <Ionicons name="information-circle-outline" size={18} color={colors.goldDark} />
                  <Text style={styles.infoText}>
                    Your account signs in with a one-time code sent to your mobile number. Keep your
                    phone number current in your profile so you can receive sign-in codes.
                  </Text>
                </View>
              )}
            </View>
          </FadeInUp>

          {/* ---------- Help ---------- */}
          <FadeInUp delay={380}>
            <View style={styles.helpCard}>
              <View style={styles.helpIcon}>
                <Ionicons name="headset-outline" size={26} color={colors.gold} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.helpTitle}>Need help?</Text>
                <Text style={styles.helpBody}>
                  Support for orders, delivery, payments or account access.
                </Text>
              </View>
              <Pressable
                onPress={() => router.push("/contact" as any)}
                style={({ pressed }) => [styles.helpBtn, pressed && { opacity: 0.9 }]}
              >
                <Text style={styles.helpBtnText}>Contact</Text>
              </Pressable>
            </View>
          </FadeInUp>

          {/* ---------- Sign out ---------- */}
          <FadeInUp delay={440}>
            <View style={styles.signOutCard}>
              <View style={styles.signOutIcon}>
                <Ionicons name="log-out-outline" size={22} color={colors.red} />
              </View>
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text style={styles.signOutTitle}>Sign out</Text>
                <Text style={styles.signOutSubtitle}>Recommended on shared devices.</Text>
              </View>
              <View style={styles.signOutButtonWrap}>
                <LogoutButton isDark={isDark} />
              </View>
            </View>
          </FadeInUp>

          {/* ---------- Brand footer ---------- */}
          <FadeInUp delay={500}>
            <View style={styles.brandFooter}>
              <Wordmark size={20} />
            </View>
          </FadeInUp>
        </View>
      </ScrollView>

      {/* ---------- Edit profile modal ---------- */}
      <Modal
        visible={profileEditorOpen}
        animationType="slide"
        presentationStyle="pageSheet"
        onRequestClose={() => setProfileEditorOpen(false)}
      >
        <View
          style={[styles.editorRoot, { paddingTop: Platform.OS === "android" ? insets.top : 0 }]}
        >
          <View style={styles.editorHeader}>
            <View style={styles.editorIcon}>
              <Ionicons name="create-outline" size={20} color={colors.goldDark} />
            </View>
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={styles.editorTitle}>Edit your profile</Text>
              <Text style={styles.editorSubtitle}>Update your account details.</Text>
            </View>
            <Pressable
              style={styles.editorCloseButton}
              onPress={() => setProfileEditorOpen(false)}
              hitSlop={8}
            >
              <Ionicons name="close" size={20} color={colors.body} />
            </Pressable>
          </View>

          <View style={{ flex: 1 }}>
            <UpdateProfile isDark={isDark} />
          </View>
        </View>
      </Modal>

      {/* ---------- Avatar modal ---------- */}
      <Modal
        visible={showAvatar && Boolean(avatarUrl)}
        transparent
        animationType="fade"
        statusBarTranslucent
        onRequestClose={() => setShowAvatar(false)}
      >
        <Pressable style={styles.modalBackdrop} onPress={() => setShowAvatar(false)}>
          <View style={styles.modalCard} onStartShouldSetResponder={() => true}>
            <Pressable style={styles.modalCloseButton} onPress={() => setShowAvatar(false)}>
              <Ionicons name="close" size={22} color={colors.ink} />
            </Pressable>

            <Image source={{ uri: avatarUrl }} style={styles.modalImage} resizeMode="contain" />
          </View>
        </Pressable>
      </Modal>
    </View>
  );
}

/* =========================================================
   EXPORT: theme provider + screen (sab isi file mein)
========================================================= */

export default function Profile() {
  const system = useColorScheme();
  const [mode, setModeState] = useState<ThemeMode>("system");

  // Saved choice load karo
  useEffect(() => {
    AsyncStorage.getItem(THEME_STORAGE_KEY)
      .then((v) => {
        if (v === "light" || v === "dark" || v === "system") setModeState(v);
      })
      .catch(() => {});
  }, []);

  const setMode = useCallback((m: ThemeMode) => {
    setModeState(m);
    AsyncStorage.setItem(THEME_STORAGE_KEY, m).catch(() => {});
  }, []);

  const isDark = mode === "system" ? system === "dark" : mode === "dark";

  const value = useMemo<ThemeCtxValue>(
    () => ({ mode, isDark, colors: isDark ? darkTheme : lightTheme, setMode }),
    [mode, isDark, setMode]
  );

  return (
    <ThemeCtx.Provider value={value}>
      <ProfileScreen />
    </ThemeCtx.Provider>
  );
}