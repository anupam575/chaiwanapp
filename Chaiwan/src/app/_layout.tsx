import { useEffect, useRef } from "react";
import { ActivityIndicator, StyleSheet, Text, View } from "react-native";
import { Slot } from "expo-router";
import { Provider, useDispatch, useSelector } from "react-redux";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { SafeAreaProvider } from "react-native-safe-area-context";

import { store } from "../redux/store";
import { fetchUser } from "../redux/slices/authSlice";
import type { AppDispatch, RootState } from "../redux/store";

const queryClient = new QueryClient();

export default function RootLayout() {
  return (
    <SafeAreaProvider>
      <Provider store={store}>
        <QueryClientProvider client={queryClient}>
          <RootContent />
        </QueryClientProvider>
      </Provider>
    </SafeAreaProvider>
  );
}

function RootContent() {
  const dispatch = useDispatch<AppDispatch>();
  const { authChecked, loading } = useSelector((state: RootState) => state.auth);
  const hasFetchedRef = useRef(false);

  useEffect(() => {
    if (!hasFetchedRef.current && !authChecked) {
      hasFetchedRef.current = true;
      dispatch(fetchUser());
    }
  }, [authChecked, dispatch]);

  if (!authChecked && loading) {
    return (
      <View style={styles.center}>
        <ActivityIndicator color="#8a6d2f" />
        <Text style={styles.loadingText}>Loading...</Text>
      </View>
    );
  }

  return (
    <View style={styles.root}>
      <Slot />
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: "#fff" },
  center: { flex: 1, alignItems: "center", justifyContent: "center", gap: 8 },
  loadingText: { color: "#6b6459" },
});