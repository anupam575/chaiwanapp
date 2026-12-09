import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Animated,
  Easing,
  Pressable,
  StyleSheet,
  Text,
  View,
  useColorScheme,
  type StyleProp,
  type ViewStyle,
} from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useDispatch } from "react-redux";
import { useRouter, type Href } from "expo-router";

import API from "../../utils/axiosInstance";
import { clearUser } from "../../redux/slices/authSlice";

type Status = "idle" | "loading";

type Props = {
  /** true => pehle "Are you sure?" confirmation dikhata hai (default: false) */
  confirm?: boolean;
  /**
   * Profile se theme pass karo: <LogoutButton isDark={isDark} />
   * Na do to phone ki system theme follow hogi.
   */
  isDark?: boolean;
  style?: StyleProp<ViewStyle>;
};

/* Logout ke baad seedha yahin jayega: src/app/(app)/(tabs)/index.tsx */
const AFTER_LOGOUT_ROUTE = "/(app)/(tabs)";

/* Chai-Wan logo palette: gold + black + white */
const LIGHT = {
  bg: "#ffffff",
  border: "#c2912a",
  accent: "#9a7019",
  fill: "#111111",
  onFill: "#ffffff",
};

const DARK = {
  bg: "#1a1814",
  border: "#d4a437",
  accent: "#e3b85a",
  fill: "#d4a437",
  onFill: "#111111",
};

/** Content ko mount par fade + scale-in karta hai (idle/loading ke beech smooth swap). */
const Swap = ({ children }: { children: React.ReactNode }) => {
  const v = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    Animated.timing(v, {
      toValue: 1,
      duration: 220,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: true,
    }).start();
  }, [v]);

  return (
    <Animated.View
      style={[
        styles.content,
        {
          opacity: v,
          transform: [{ scale: v.interpolate({ inputRange: [0, 1], outputRange: [0.85, 1] }) }],
        },
      ]}
    >
      {children}
    </Animated.View>
  );
};

const LogoutButton = ({ confirm = false, isDark, style }: Props) => {
  const dispatch = useDispatch<any>();
  const router = useRouter();
  const system = useColorScheme();
  const [status, setStatus] = useState<Status>("idle");

  const dark = isDark ?? system === "dark";
  const t = useMemo(() => (dark ? DARK : LIGHT), [dark]);

  const press = useRef(new Animated.Value(1)).current;
  const fill = useRef(new Animated.Value(0)).current;
  const shake = useRef(new Animated.Value(0)).current;

  const pressTo = (value: number) =>
    Animated.spring(press, {
      toValue: value,
      speed: 40,
      bounciness: 6,
      useNativeDriver: true,
    }).start();

  const runShake = () =>
    Animated.sequence([
      Animated.timing(shake, { toValue: 8, duration: 50, useNativeDriver: true }),
      Animated.timing(shake, { toValue: -8, duration: 50, useNativeDriver: true }),
      Animated.timing(shake, { toValue: 5, duration: 50, useNativeDriver: true }),
      Animated.timing(shake, { toValue: -5, duration: 50, useNativeDriver: true }),
      Animated.timing(shake, { toValue: 0, duration: 50, useNativeDriver: true }),
    ]).start();

  const performLogout = async () => {
    setStatus("loading");
    Animated.timing(fill, {
      toValue: 1,
      duration: 280,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: true,
    }).start();

    try {
      await API.post("/logout");

      // Pehle seedha index screen par jao, phir user clear karo.
      // Isse profile ka "signed-out" view ek pal ke liye bhi nahi dikhta.
      router.replace(AFTER_LOGOUT_ROUTE as Href);
      dispatch(clearUser());
    } catch (error: any) {
      setStatus("idle");
      Animated.timing(fill, {
        toValue: 0,
        duration: 240,
        easing: Easing.in(Easing.cubic),
        useNativeDriver: true,
      }).start();
      runShake();

      const message = error?.response?.data?.message || "Logout failed, please try again.";
      Alert.alert("Logout failed", message);
    }
  };

  const handlePress = () => {
    if (status !== "idle") return;

    if (confirm) {
      Alert.alert("Sign out?", "You will need to sign in again with a one-time code.", [
        { text: "Cancel", style: "cancel" },
        { text: "Sign out", style: "destructive", onPress: performLogout },
      ]);
      return;
    }

    performLogout();
  };

  const busy = status !== "idle";

  return (
    <Pressable
      onPress={handlePress}
      onPressIn={() => !busy && pressTo(0.95)}
      onPressOut={() => pressTo(1)}
      disabled={busy}
      accessibilityRole="button"
      accessibilityLabel={busy ? "Logging out" : "Logout"}
      accessibilityState={{ busy }}
    >
      <Animated.View
        style={[
          styles.button,
          { backgroundColor: t.bg, borderColor: t.border },
          style,
          { transform: [{ translateX: shake }, { scale: press }] },
        ]}
      >
        <Animated.View
          pointerEvents="none"
          style={[
            styles.fill,
            {
              backgroundColor: t.fill,
              opacity: fill,
              transform: [{ scale: fill.interpolate({ inputRange: [0, 1], outputRange: [0, 1] }) }],
            },
          ]}
        />

        {status === "idle" && (
          <Swap key="idle">
            <Ionicons name="log-out-outline" size={18} color={t.accent} />
            <Text style={[styles.idleText, { color: t.accent }]}>Logout</Text>
          </Swap>
        )}

        {status === "loading" && (
          <Swap key="loading">
            <ActivityIndicator size="small" color={t.onFill} />
            <Text style={[styles.busyText, { color: t.onFill }]}>Signing out…</Text>
          </Swap>
        )}
      </Animated.View>
    </Pressable>
  );
};

export default LogoutButton;

const styles = StyleSheet.create({
  button: {
    minWidth: 132,
    minHeight: 46,
    paddingHorizontal: 16,
    paddingVertical: 11,
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 1.5,
    borderRadius: 14,
    overflow: "hidden",
  },
  fill: {
    position: "absolute",
    width: 420,
    height: 420,
    borderRadius: 210,
  },
  content: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
  },
  idleText: {
    fontSize: 14,
    fontWeight: "800",
    letterSpacing: 0.2,
  },
  busyText: {
    fontSize: 14,
    fontWeight: "800",
    letterSpacing: 0.2,
  },
});