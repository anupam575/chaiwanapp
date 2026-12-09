import React from "react";
import { StyleSheet, Text, View, type StyleProp, type ViewStyle } from "react-native";

import {
  getProductQuantityLabel,
  type ProductQuantitySource,
} from "../../utils/productQuantity";

interface ProductQuantityBadgeProps {
  product?: ProductQuantitySource | null;
  style?: StyleProp<ViewStyle>;
}

export default function ProductQuantityBadge({
  product,
  style,
}: ProductQuantityBadgeProps) {
  const label = getProductQuantityLabel(product);
  if (!label) return null;

  return (
    <View style={[styles.badge, style]}>
      <Text style={styles.text} numberOfLines={1}>
        {label}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  badge: {
    alignSelf: "flex-start",
    maxWidth: "100%",
    borderRadius: 999,
    borderWidth: 1,
    borderColor: "#eadff8",
    backgroundColor: "#faf7ff",
    paddingHorizontal: 10,
    paddingVertical: 5,
  },
  text: {
    fontSize: 10,
    fontWeight: "600",
    color: "#6f35b5",
  },
});
