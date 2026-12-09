import React from "react";
import { Stack } from "expo-router";
import { View } from "react-native";

import CartFlyToCart from "../../components/section/CartAddFeedback";

export default function AppLayout() {
  return (
    <View style={{ flex: 1 }}>
      <Stack screenOptions={{ headerShown: false }}>
        <Stack.Screen name="(tabs)" />
      </Stack>
      <CartFlyToCart />
    </View>
  );
}