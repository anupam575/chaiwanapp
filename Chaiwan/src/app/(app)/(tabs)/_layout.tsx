import React, { useEffect } from "react";
import { StyleSheet, View } from "react-native";
import { Tabs } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { useDispatch, useSelector } from "react-redux";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import Header from "../../../components/Header";
import Panel from "../../../components/panel";
import CategoryProducts from "../../../components/section/product";
import FloatingCartBar from "../../../components/section/FloatingCartBar";
import {
  CategoryProvider,
  useCategory,
} from "../../../context/CategoryContext";
import { fetchCart } from "../../../redux/slices/cartSlice";

interface CartItem {
  quantity?: number | string;
  qty?: number | string;
  count?: number | string;
}

interface RootStateLike {
  auth: { isAuthenticated: boolean };
  cart?: { cart?: { items?: CartItem[] } };
}

const getCartCount = (items: unknown): number =>
  Array.isArray(items)
    ? (items as CartItem[]).reduce(
        (total, item) =>
          total + Number(item?.quantity || item?.qty || item?.count || 1),
        0,
      )
    : 0;

/* ---------------------------------------------------------
   THEME — CHAI-WAN logo ke colors (Navy + Gold)
   Header, Cart, Product screens ke saath same palette.
--------------------------------------------------------- */
const COLORS = {
  ink: "#0b1b33", // logo navy
  gold: "#c99a2e", // logo gold
  goldDark: "#a67c1a", // active tab (white bg par readable)
  muted: "#858b90",
  border: "#eee9dd",
  white: "#ffffff",
  screenBg: "#f7f6f2", // products overlay ka background
};

// Provider sabse bahar, taaki Panel aur overlay dono ek hi state dekhein
export default function TabsLayout() {
  return (
    <CategoryProvider>
      <TabsInner />
    </CategoryProvider>
  );
}

function TabsInner() {
  const dispatch = useDispatch<any>();
  const insets = useSafeAreaInsets();
  const { slug, setSlug } = useCategory();

  const tabBarHeight = 56 + insets.bottom;

  const isAuthenticated = useSelector(
    (state: RootStateLike) => state.auth.isAuthenticated,
  );

  const cartCount = useSelector((state: RootStateLike) =>
    getCartCount(state?.cart?.cart?.items),
  );

  useEffect(() => {
    if (isAuthenticated) {
      dispatch(fetchCart());
    }
  }, [isAuthenticated, dispatch]);

  return (
    <View style={{ flex: 1 }}>
      <Header />
      <Panel />

      {/* Tabs + category overlay + floating cart bar ek hi container me */}
      <View style={{ flex: 1 }}>
        <Tabs
          screenListeners={{
            // Bottom tab (Home/Shop/Orders/Cart) dabate hi category selection hat jaye
            tabPress: () => setSlug(null),
          }}
          screenOptions={{
            headerShown: false,
            tabBarShowLabel: true,
            tabBarActiveTintColor: COLORS.goldDark,
            tabBarInactiveTintColor: COLORS.muted,
            tabBarLabelStyle: {
              fontSize: 11,
              fontWeight: "600",
              marginTop: 1,
            },
            tabBarStyle: {
              backgroundColor: COLORS.white,
              borderTopColor: COLORS.border,
              borderTopWidth: 1,
              height: tabBarHeight,
              paddingTop: 6,
              paddingBottom: Math.max(insets.bottom, 5),
              elevation: 10,
              shadowColor: COLORS.ink,
              shadowOpacity: 0.06,
              shadowRadius: 8,
              shadowOffset: { width: 0, height: -3 },
            },
            tabBarBadgeStyle: {
              backgroundColor: COLORS.ink,
              color: COLORS.white,
              fontSize: 10,
              fontWeight: "700",
            },
          }}
        >
          <Tabs.Screen
            name="index"
            options={{
              title: "Home",
              tabBarIcon: ({ color, size }) => (
                <Ionicons name="home-outline" size={size} color={color} />
              ),
            }}
          />
          <Tabs.Screen
            name="shop"
            options={{
              title: "Shop",
              tabBarIcon: ({ color, size }) => (
                <Ionicons name="grid-outline" size={size} color={color} />
              ),
            }}
          />
          <Tabs.Screen
            name="orders"
            options={{
              title: "Orders",
              tabBarIcon: ({ color, size }) => (
                <Ionicons name="receipt-outline" size={size} color={color} />
              ),
            }}
          />
          <Tabs.Screen
            name="cart"
            options={{
              title: "Cart",
              tabBarBadge:
                cartCount > 0 ? (cartCount > 99 ? "99+" : cartCount) : undefined,
              tabBarIcon: ({ color, size }) => (
                <Ionicons name="cart-outline" size={size} color={color} />
              ),
            }}
          />
          {/* ❌ product wala <Tabs.Screen name="product" /> hata diya (ab route nahi hai) */}
        </Tabs>

        {/* Category select hone par products tab bar ke upar overlay hote hain */}
        {slug ? (
          <View
            style={[
              StyleSheet.absoluteFill,
              { bottom: tabBarHeight, backgroundColor: COLORS.screenBg },
            ]}
          >
            <CategoryProducts slug={slug} />
          </View>
        ) : null}

        {/* Blinkit style "View cart": screen par FIXED (scroll nahi hota),
            tab bar ke theek upar, overlay ke upar bhi dikhta hai.
            Cart tab par apne aap hide ho jata hai. */}
        <FloatingCartBar bottomOffset={tabBarHeight} />
      </View>
    </View>
  );
}