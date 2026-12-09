import { useState, type ReactNode } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { MaterialIcons } from "@expo/vector-icons";

interface FilterSectionProps {
  title: string;
  children: ReactNode;
  open?: boolean;
  onToggle?: () => void;
  defaultOpen?: boolean;
}

// CHAI-WAN logo palette: black + gold (const names purane hi rakhe hain)
const GREEN = "#b8860b"; // logo gold
const GREEN_SOFT = "#fcf7e8";
const GREEN_CHIP = "#f6e9c3";
const LINE = "#ece8df";

export default function FilterSection({
  title,
  children,
  open,
  onToggle,
  defaultOpen = true,
}: FilterSectionProps) {
  const [innerOpen, setInnerOpen] = useState(defaultOpen);

  // open/onToggle diye ho to parent control karta hai, warna khud
  const isControlled = open !== undefined;
  const isOpen = isControlled ? open : innerOpen;
  const toggle = onToggle ?? (() => setInnerOpen((prev) => !prev));

  return (
    <View style={styles.section}>
      <Pressable
        onPress={toggle}
        accessibilityRole="button"
        accessibilityState={{ expanded: isOpen }}
        android_ripple={{ color: "rgba(184,134,11,0.10)" }}
        style={styles.header}
      >
        <Text style={styles.title}>{title}</Text>
        <View style={[styles.chevron, isOpen && styles.chevronOpen]}>
          <MaterialIcons
            name={isOpen ? "expand-less" : "expand-more"}
            size={20}
            color={GREEN}
          />
        </View>
      </Pressable>

      {isOpen && <View style={styles.body}>{children}</View>}
    </View>
  );
}

const styles = StyleSheet.create({
  section: {
    borderBottomWidth: 1,
    borderBottomColor: LINE,
    paddingHorizontal: 16,
    paddingVertical: 4,
  },
  header: {
    minHeight: 52,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  title: { fontSize: 15, fontWeight: "800", color: "#111111" },
  chevron: {
    height: 30,
    width: 30,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 15,
    backgroundColor: GREEN_SOFT,
  },
  chevronOpen: { backgroundColor: GREEN_CHIP },
  body: { paddingTop: 2, paddingBottom: 16 },
});