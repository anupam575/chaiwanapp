import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Animated,
  Pressable,
  RefreshControl,
  ScrollView,
  StatusBar,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { useRouter } from "expo-router";
import { useDispatch, useSelector } from "react-redux";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import Toast from "react-native-toast-message";

import {
  fetchAddresses,
  addAddress,
  updateAddress,
  deleteAddress,
  setDefaultAddress,
} from "../../redux/slices/addressSlice";
import {
  AddressCard,
  AddressFormSheet,
  UI,
  errMessage,
  useAddressForm,
  type Address,
  type CustomerLike,
  type Id,
} from "../../components/section/AddressFormSheet";

/* =========================================================
   THEME (Chai-Wan logo: white + black + gold)
========================================================= */

const T = {
  gold: "#c2912a",
  goldDark: "#9a7019",
  goldSoft: "#fbf4e3",
  goldLine: "#ecd9a8",
  black: "#111111",
  bg: "#f7f5ef",
  border: "#e9e5d9",
  divider: "#f0ede4",
  skel: "#ece8df",
};

const SHADOW = {
  shadowColor: "#111111",
  shadowOpacity: 0.05,
  shadowRadius: 8,
  shadowOffset: { width: 0, height: 2 },
  elevation: 1,
} as const;

/* =========================================================
   SHARED: HEADER
========================================================= */

function PageHeader({
  topInset,
  title,
  subtitle,
  onBack,
}: {
  topInset: number;
  title: string;
  subtitle?: string;
  onBack: () => void;
}) {
  return (
    <View style={[s.header, { paddingTop: topInset + 8 }]}>
      <Pressable
        onPress={onBack}
        hitSlop={10}
        accessibilityRole="button"
        accessibilityLabel="Go back"
        style={({ pressed }) => [
          s.backBtn,
          pressed && { backgroundColor: T.goldSoft, transform: [{ scale: 0.96 }] },
        ]}
      >
        <Ionicons name="chevron-back" size={24} color={T.black} style={{ marginLeft: -2 }} />
      </Pressable>

      <View style={{ flex: 1 }}>
        <Text style={s.headerTitle}>{title}</Text>
        {!!subtitle && <Text style={s.headerSub}>{subtitle}</Text>}
      </View>
    </View>
  );
}

/* =========================================================
   AUTH GATE
========================================================= */

export default function AddressPage() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { isAuthenticated, authChecked } = useSelector((state: any) => state.auth || {});

  if (!authChecked) return <AddressSkeleton topInset={insets.top} />;

  if (!isAuthenticated) {
    return (
      <View style={s.root}>
        <StatusBar barStyle="dark-content" backgroundColor="#ffffff" />
        <PageHeader
          topInset={insets.top}
          title="My addresses"
          onBack={() => (router.canGoBack() ? router.back() : router.push("/"))}
        />
        <View style={s.gateWrap}>
          <View style={s.gateCard}>
            <View style={s.gateIcon}>
              <Ionicons name="location" size={32} color={T.gold} />
            </View>
            <Text style={s.gateTitle}>Sign in to manage addresses</Text>
            <Text style={s.gateText}>
              Your saved delivery addresses are linked to your account, so you can check out faster.
            </Text>
            <Pressable
              onPress={() => router.push("/auth/otp" as any)}
              style={({ pressed }) => [s.gateBtn, pressed && { opacity: 0.9 }]}
            >
              <Text style={s.gateBtnText}>Sign in</Text>
              <Ionicons name="arrow-forward" size={18} color={T.gold} />
            </Pressable>
          </View>
        </View>
      </View>
    );
  }

  return <AddressPageContent />;
}

/* =========================================================
   MAIN CONTENT
========================================================= */

function AddressPageContent() {
  const dispatch = useDispatch<any>();
  const router = useRouter();
  const insets = useSafeAreaInsets();

  const { addresses = [], loading: addressLoading } = useSelector(
    (state: any) => state.address || {}
  ) as { addresses?: Address[]; loading?: boolean };

  const customer = useSelector(
    (state: any) =>
      state.auth?.user || state.user?.user || state.profile?.user || state.profile?.profile || null
  ) as CustomerLike | null;

  const form = useAddressForm(customer);

  const [selectedAddressId, setSelectedAddressId] = useState<Id | null>(null);
  const [initialised, setInitialised] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [fetchError, setFetchError] = useState("");
  const [saving, setSaving] = useState(false);

  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  /* ----- fetch ----- */
  const load = useCallback(async () => {
    try {
      if (mounted.current) setFetchError("");
      await dispatch(fetchAddresses()).unwrap();
    } catch (err) {
      if (mounted.current) setFetchError(errMessage(err, "Unable to load your addresses."));
    }
  }, [dispatch]);

  useEffect(() => {
    (async () => {
      await load();
      if (mounted.current) setInitialised(true);
    })();
  }, [load]);

  const onRefresh = async () => {
    setRefreshing(true);
    await load();
    if (mounted.current) setRefreshing(false);
  };

  /* ----- keep a valid selection ----- */
  useEffect(() => {
    if (!addresses.length) {
      if (selectedAddressId !== null) setSelectedAddressId(null);
      return;
    }
    if (!addresses.some((a) => a.id === selectedAddressId)) {
      const preferred = addresses.find((a) => a.isDefault) || addresses[0];
      setSelectedAddressId(preferred.id);
    }
  }, [addresses, selectedAddressId]);

  /* ----- actions ----- */
  const handleSave = async () => {
    if (!form.validate()) {
      Toast.show({ type: "error", text1: "Please review the highlighted fields." });
      return;
    }

    try {
      setSaving(true);
      let saved: Address;

      if (form.editingId != null) {
        saved = await dispatch(
          updateAddress({ id: form.editingId, payload: form.formData })
        ).unwrap();
        Toast.show({ type: "success", text1: "Address updated" });
      } else {
        saved = await dispatch(addAddress(form.formData)).unwrap();
        Toast.show({ type: "success", text1: "New address saved" });
      }

      setSelectedAddressId(saved.id);
      form.close();
    } catch (err) {
      Toast.show({ type: "error", text1: errMessage(err, "Unable to save this address.") });
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (id: Id) => {
    try {
      await dispatch(deleteAddress(id)).unwrap();
      Toast.show({ type: "success", text1: "Address removed" });
    } catch (err) {
      Toast.show({ type: "error", text1: errMessage(err, "Unable to remove this address.") });
    }
  };

  const confirmDelete = (id: Id) => {
    Alert.alert("Remove address?", "This delivery address will be deleted.", [
      { text: "Cancel", style: "cancel" },
      { text: "Remove", style: "destructive", onPress: () => handleDelete(id) },
    ]);
  };

  const handleSetDefault = async (id: Id) => {
    try {
      await dispatch(setDefaultAddress(id)).unwrap();
      setSelectedAddressId(id);
      Toast.show({ type: "success", text1: "Default address updated" });
    } catch (err) {
      Toast.show({ type: "error", text1: errMessage(err, "Unable to update default address.") });
    }
  };

  if (!initialised) return <AddressSkeleton topInset={insets.top} />;

  const hasAddresses = addresses.length > 0;

  return (
    <View style={s.root}>
      <StatusBar barStyle="dark-content" backgroundColor="#ffffff" />

      <PageHeader
        topInset={insets.top}
        title="My addresses"
        subtitle={
          hasAddresses
            ? `${addresses.length} saved ${addresses.length === 1 ? "address" : "addresses"}`
            : "Manage your delivery locations"
        }
        onBack={() => (router.canGoBack() ? router.back() : router.push("/"))}
      />

      {/* ---------- Content ---------- */}
      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={[s.content, { paddingBottom: insets.bottom + 104 }]}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={onRefresh}
            tintColor={T.gold}
            colors={[T.gold]}
          />
        }
      >
        {/* use current location */}
        <Pressable
          onPress={() => form.openNew({ locate: true })}
          accessibilityRole="button"
          style={({ pressed }) => [s.locateTile, pressed && { backgroundColor: T.goldSoft }]}
        >
          <View style={s.locateIcon}>
            <Ionicons name="locate" size={20} color={T.goldDark} />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={s.locateTitle}>Use my current location</Text>
            <Text style={s.locateSub}>Fill in the address automatically</Text>
          </View>
          <Ionicons name="chevron-forward" size={18} color="#a5a79f" />
        </Pressable>

        {!!fetchError && (
          <View style={s.errorBanner}>
            <Ionicons name="alert-circle" size={20} color={UI.red} />
            <Text style={s.errorBannerText}>{fetchError}</Text>
            <Pressable onPress={onRefresh} hitSlop={8} style={s.retryBtn}>
              <Text style={s.retryText}>Retry</Text>
            </Pressable>
          </View>
        )}

        {hasAddresses ? (
          <>
            <View style={s.sectionHead}>
              <Text style={s.sectionTitle}>Saved addresses</Text>
              <Text style={s.sectionHint}>Tap a card to select</Text>
            </View>

            <View style={{ gap: 12 }}>
              {addresses.map((address) => (
                <AddressCard
                  key={String(address.id)}
                  address={address}
                  selected={selectedAddressId === address.id}
                  onSelect={() => setSelectedAddressId(address.id)}
                  onEdit={() => form.openEdit(address)}
                  onDelete={() => confirmDelete(address.id)}
                  onSetDefault={() => handleSetDefault(address.id)}
                />
              ))}
            </View>
          </>
        ) : (
          !addressLoading &&
          !fetchError && (
            <View style={s.empty}>
              <View style={s.emptyIcon}>
                <Ionicons name="location-outline" size={34} color={T.gold} />
              </View>
              <Text style={s.emptyTitle}>No saved addresses yet</Text>
              <Text style={s.emptyText}>
                Save your home or office address once, and checkout becomes quick and easy.
              </Text>
            </View>
          )
        )}

        {addressLoading && !hasAddresses && !fetchError && (
          <ActivityIndicator style={{ marginTop: 24 }} color={T.gold} />
        )}
      </ScrollView>

      {/* ---------- Sticky add button ---------- */}
      <View style={[s.bar, { paddingBottom: Math.max(insets.bottom, 12) }]}>
        <Pressable
          onPress={() => form.openNew()}
          accessibilityRole="button"
          style={({ pressed }) => [s.addBtn, pressed && { opacity: 0.9 }]}
        >
          <Ionicons name="add" size={22} color={T.gold} />
          <Text style={s.addBtnText}>{hasAddresses ? "Add new address" : "Add your first address"}</Text>
        </Pressable>
      </View>

      <AddressFormSheet form={form} saving={saving} onSave={handleSave} />
    </View>
  );
}

/* =========================================================
   SKELETON (halka pulse animation)
========================================================= */

function AddressSkeleton({ topInset = 0 }: { topInset?: number }) {
  const pulse = useRef(new Animated.Value(0.55)).current;

  useEffect(() => {
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(pulse, { toValue: 1, duration: 700, useNativeDriver: true }),
        Animated.timing(pulse, { toValue: 0.55, duration: 700, useNativeDriver: true }),
      ])
    );
    loop.start();
    return () => loop.stop();
  }, [pulse]);

  return (
    <View style={s.root}>
      <StatusBar barStyle="dark-content" backgroundColor="#ffffff" />
      <View style={[s.header, { paddingTop: topInset + 8 }]}>
        <View style={s.backBtn} />
        <View style={{ flex: 1, gap: 8 }}>
          <View style={[s.skelBar, { width: 140 }]} />
          <View style={[s.skelBar, { width: 96, height: 10 }]} />
        </View>
      </View>

      <Animated.View style={{ padding: 16, gap: 12, opacity: pulse }}>
        <View style={[s.skelCard, { height: 64 }]} />
        <View style={[s.skelBar, { width: 130, marginTop: 6 }]} />
        <View style={s.skelCard} />
        <View style={s.skelCard} />
      </Animated.View>
    </View>
  );
}

/* =========================================================
   STYLES
========================================================= */

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: T.bg },

  /* header: flat, compact */
  header: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingHorizontal: 16,
    paddingBottom: 12,
    backgroundColor: "#ffffff",
    borderBottomWidth: 1,
    borderBottomColor: T.border,
  },
  backBtn: {
    width: 42,
    height: 42,
    borderRadius: 14,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "#fff",
    borderWidth: 1,
    borderColor: T.goldLine,
    shadowColor: "#111111",
    shadowOpacity: 0.08,
    shadowRadius: 6,
    shadowOffset: { width: 0, height: 2 },
    elevation: 2,
  },
  headerTitle: { fontSize: 19, fontWeight: "800", color: UI.ink, letterSpacing: -0.2 },
  headerSub: { marginTop: 1, fontSize: 12.5, color: UI.muted },

  content: { paddingHorizontal: 16, paddingTop: 16, gap: 16 },

  /* current location tile */
  locateTile: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    padding: 14,
    borderRadius: 16,
    backgroundColor: "#fff",
    borderWidth: 1,
    borderColor: T.border,
    ...SHADOW,
  },
  locateIcon: {
    width: 42,
    height: 42,
    borderRadius: 14,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: T.goldSoft,
    borderWidth: 1,
    borderColor: T.goldLine,
  },
  locateTitle: { fontSize: 15, fontWeight: "800", color: UI.ink },
  locateSub: { marginTop: 2, fontSize: 12.5, color: UI.muted },

  errorBanner: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    padding: 12,
    borderRadius: 14,
    backgroundColor: UI.redSoft,
    borderWidth: 1,
    borderColor: UI.redLine,
  },
  errorBannerText: { flex: 1, fontSize: 13, lineHeight: 18, color: UI.red },
  retryBtn: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 10,
    backgroundColor: "#fff",
    borderWidth: 1,
    borderColor: UI.redLine,
  },
  retryText: { fontSize: 12.5, fontWeight: "800", color: UI.red },

  sectionHead: {
    flexDirection: "row",
    alignItems: "baseline",
    justifyContent: "space-between",
    marginBottom: -4,
  },
  sectionTitle: { fontSize: 16, fontWeight: "800", color: UI.ink },
  sectionHint: { fontSize: 12, color: UI.muted },

  /* empty */
  empty: {
    alignItems: "center",
    backgroundColor: "#fff",
    borderRadius: 18,
    borderWidth: 1,
    borderColor: T.border,
    paddingVertical: 36,
    paddingHorizontal: 24,
    ...SHADOW,
  },
  emptyIcon: {
    width: 72,
    height: 72,
    borderRadius: 36,
    backgroundColor: T.goldSoft,
    borderWidth: 1,
    borderColor: T.goldLine,
    alignItems: "center",
    justifyContent: "center",
  },
  emptyTitle: { marginTop: 16, fontSize: 18, fontWeight: "800", color: UI.ink },
  emptyText: { marginTop: 6, fontSize: 13.5, lineHeight: 20, color: UI.muted, textAlign: "center" },

  /* sticky bar */
  bar: {
    position: "absolute",
    left: 0,
    right: 0,
    bottom: 0,
    paddingHorizontal: 16,
    paddingTop: 10,
    backgroundColor: "#ffffff",
    borderTopWidth: 1,
    borderTopColor: T.border,
    shadowColor: "#111111",
    shadowOpacity: 0.06,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: -3 },
    elevation: 10,
  },
  addBtn: {
    height: 52,
    borderRadius: 14,
    backgroundColor: T.black,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
  },
  addBtnText: { fontSize: 15.5, fontWeight: "800", color: "#fff" },

  /* gate */
  gateWrap: { flex: 1, justifyContent: "center", padding: 16 },
  gateCard: {
    alignItems: "center",
    backgroundColor: "#fff",
    borderRadius: 18,
    borderWidth: 1,
    borderColor: T.border,
    padding: 26,
    ...SHADOW,
  },
  gateIcon: {
    width: 68,
    height: 68,
    borderRadius: 34,
    backgroundColor: T.goldSoft,
    borderWidth: 1,
    borderColor: T.goldLine,
    alignItems: "center",
    justifyContent: "center",
  },
  gateTitle: { marginTop: 16, fontSize: 19, fontWeight: "800", color: UI.ink, textAlign: "center" },
  gateText: { marginTop: 8, fontSize: 14, lineHeight: 20, color: UI.muted, textAlign: "center" },
  gateBtn: {
    marginTop: 22,
    height: 50,
    alignSelf: "stretch",
    borderRadius: 14,
    backgroundColor: T.black,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
  },
  gateBtnText: { fontSize: 15, fontWeight: "800", color: "#fff" },

  /* skeleton */
  skelBar: { height: 16, borderRadius: 8, backgroundColor: T.skel },
  skelCard: { height: 150, borderRadius: 16, backgroundColor: T.skel },
});