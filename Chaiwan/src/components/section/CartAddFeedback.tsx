import React, { useEffect, useRef, useState } from "react";
import {
  Animated,
  DeviceEventEmitter,
  Easing,
  Image,
  StyleSheet,
  View,
  useWindowDimensions,
} from "react-native";
import { Ionicons } from "@expo/vector-icons";
import * as Speech from "expo-speech";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import {
  CART_ITEM_ADDED_EVENT,
  type CartAddedEventPayload,
  type CartItem,
} from "../../redux/slices/cartSlice";

const API_BASE = (process.env.EXPO_PUBLIC_API_URL ?? "")
  .replace(/\/api\/v1\/?$/i, "")
  .replace(/\/+$/, "");
const FLY_SIZE = 58;

function getItemImage(item?: CartItem): string | undefined {
  if (!item) return undefined;
  const product = item.product as Record<string, unknown> | undefined;
  const raw = item.imageUrl ?? item.image ?? item.thumbnail ?? product?.image;
  const image = typeof raw === "string"
    ? raw
    : raw && typeof raw === "object"
      ? ((raw as Record<string, unknown>).url ??
        (raw as Record<string, unknown>).secure_url ??
        (raw as Record<string, unknown>).mobile ??
        (raw as Record<string, unknown>).src)
      : undefined;
  if (typeof image !== "string" || !image.trim()) return undefined;
  if (/^(https?:|data:)/i.test(image)) return image;
  return `${API_BASE}${image.startsWith("/") ? "" : "/"}${image}`;
}

/** Mount once above the app navigator. Flies the tapped product image to the Cart tab. */
export default function CartFlyToCart() {
  const { width, height } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const [flight, setFlight] = useState<CartAddedEventPayload | null>(null);
  const progress = useRef(new Animated.Value(0)).current;
  const currentAnimation = useRef<Animated.CompositeAnimation | null>(null);

  useEffect(() => {
    const subscription = DeviceEventEmitter.addListener(
      CART_ITEM_ADDED_EVENT,
      (payload: CartAddedEventPayload) => {
        currentAnimation.current?.stop();
        progress.setValue(0);
        setFlight(payload);

        Speech.stop()
          .catch(() => undefined)
          .then(() => Speech.speak("Added to cart", { rate: 0.95, pitch: 1 }))
          .catch(() => undefined);

        const animation = Animated.timing(progress, {
          toValue: 1,
          duration: 680,
          easing: Easing.inOut(Easing.cubic),
          useNativeDriver: true,
        });
        currentAnimation.current = animation;
        animation.start(({ finished }) => {
          if (finished) setFlight(null);
        });
      },
    );

    return () => {
      subscription.remove();
      currentAnimation.current?.stop();
      Speech.stop().catch(() => undefined);
    };
  }, [progress]);

  if (!flight) return null;

  const imageUri = flight.origin?.imageUrl || getItemImage(flight.item);
  const origin = flight.origin;
  const startX = origin
    ? origin.x + (origin.width - FLY_SIZE) / 2
    : width / 2 - FLY_SIZE / 2;
  const startY = origin
    ? origin.y + (origin.height - FLY_SIZE) / 2
    : height * 0.45;

  // Four-tab layout: Cart icon sits in the center of the last tab.
  const targetX = width * 0.875 - FLY_SIZE / 2;
  const targetY = height - insets.bottom - 39 - FLY_SIZE / 2;

  const translateX = progress.interpolate({
    inputRange: [0, 1],
    outputRange: [startX, targetX],
  });
  const translateY = progress.interpolate({
    inputRange: [0, 1],
    outputRange: [startY, targetY],
  });
  const scale = progress.interpolate({ inputRange: [0, 0.7, 1], outputRange: [1, 0.72, 0.2] });
  const opacity = progress.interpolate({ inputRange: [0, 0.82, 1], outputRange: [1, 1, 0.15] });

  return (
    <View pointerEvents="none" style={StyleSheet.absoluteFill}>
      <Animated.View
        style={[
          styles.flyingProduct,
          {
            opacity,
            transform: [{ translateX }, { translateY }, { scale }],
          },
        ]}
      >
        {imageUri ? (
          <Image source={{ uri: imageUri }} style={styles.productImage} resizeMode="contain" />
        ) : (
          <Ionicons name="cart" size={28} color="#278516" />
        )}
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  flyingProduct: {
    position: "absolute",
    top: 0,
    left: 0,
    width: FLY_SIZE,
    height: FLY_SIZE,
    alignItems: "center",
    justifyContent: "center",
    overflow: "hidden",
    borderRadius: 14,
    borderWidth: 1,
    borderColor: "#e5ebdf",
    backgroundColor: "#fff",
    shadowColor: "#1d2c1d",
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.2,
    shadowRadius: 7,
    elevation: 8,
  },
  productImage: { width: "100%", height: "100%" },
});

