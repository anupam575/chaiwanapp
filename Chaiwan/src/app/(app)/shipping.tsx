import React, { useEffect, useMemo, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Pressable,
  ScrollView,
  StatusBar,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { useRouter, type Href } from "expo-router";
import { useDispatch, useSelector } from "react-redux";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import Toast from "react-native-toast-message";

import { saveShippingSelection } from "@/redux/slices/shippingSlice";
import {
  fetchAddresses,
  addAddress,
  updateAddress,
  deleteAddress,
  setDefaultAddress,
} from "@/redux/slices/addressSlice";
import type { AppDispatch, RootState } from "@/redux/store";
import {
  AddressCard,
  AddressFormSheet,
  UI,
  errMessage,
  useAddressForm,
  type Address,
  type CustomerLike,
  type Id,
} from "@/components/section/AddressFormSheet";
// ⚠️ Needs a React Native version of ProtectedRoute
import ProtectedRoute from "../../components/section/ProtectedRoute";

// ============================================================
// THEME (Chai-Wan logo: white + black + gold)
// ============================================================
const T = {
  gold: "#c2912a",
  goldDark: "#9a7019",
  goldSoft: "#fbf4e3",
  goldLine: "#ecd9a8",
  goldTint: "#fffaf0",
  black: "#111111",
  bg: "#f4f2ec",
  border: "#e2ddcf",
  borderSoft: "#eeebe1",
};

// Corner shape: 0 = sharp rectangle
const R = 0;

// ============================================================
// CONFIG
// ============================================================
const ROUTES = {
  payment: "/payment",
  cod: "/cod",
} as const;

const STEPS = ["Cart", "Address", "Payment"];
const ACTIVE_STEP = 1;

type PaymentType = "payment" | "cod";
type IconName = React.ComponentProps<typeof Ionicons>["name"];

interface CartItem {
  priceAtAdd?: number | string;
  quantity?: number | string;
}

interface OrderSummary {
  itemsPrice: number;
  taxPrice: number;
  shippingFee: number;
  totalPrice: number;
  itemCount: number;
}

interface LooseState {
  cart?: { cart?: { items?: CartItem[] } };
  address?: { addresses?: Address[]; loading?: boolean };
  auth?: { user?: CustomerLike | null };
  user?: { user?: CustomerLike | null };
  profile?: { user?: CustomerLike | null; profile?: CustomerLike | null };
}

// ============================================================
// PRICING — mirrors backend utils/calcOrderPrices.js EXACTLY
// ============================================================
const GST_RATE = 0.18;
const FREE_SHIPPING_THRESHOLD = 500;
const FLAT_SHIPPING_FEE = 50;

const formatPrice = (value: unknown): string =>
  Number(value || 0).toLocaleString("en-IN", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });

const getItemPrice = (item: CartItem): number => Number(item?.priceAtAdd || 0);

const calcOrderPricesPreview = (items: CartItem[]): OrderSummary => {
  if (!Array.isArray(items) || items.length === 0) {
    return { itemsPrice: 0, taxPrice: 0, shippingFee: 0, totalPrice: 0, itemCount: 0 };
  }

  const itemsPrice = items.reduce(
    (total, item) => total + getItemPrice(item) * Number(item?.quantity || 0),
    0
  );

  let shippingFee = 0;
  if (itemsPrice === 0) shippingFee = 0;
  else if (itemsPrice > FREE_SHIPPING_THRESHOLD) shippingFee = 0;
  else shippingFee = FLAT_SHIPPING_FEE;

  const taxPrice = Number((itemsPrice * GST_RATE).toFixed(2));
  const totalPrice = Number((itemsPrice + taxPrice + shippingFee).toFixed(2));
  const itemCount = items.reduce((total, item) => total + Number(item?.quantity || 0), 0);

  return { itemsPrice, taxPrice, shippingFee, totalPrice, itemCount };
};

// ============================================================
// SCREEN CONTENT
// ============================================================
const ShippingScreenContent = () => {
  const dispatch = useDispatch<AppDispatch>();
  const router = useRouter();
  const insets = useSafeAreaInsets();

  const cartItems =
    useSelector((state: RootState) => (state as unknown as LooseState).cart?.cart?.items) || [];

  const addressState = useSelector((state: RootState) => (state as unknown as LooseState).address);
  const addresses: Address[] = addressState?.addresses ?? [];
  const addressLoading = addressState?.loading ?? false;

  const customer = useSelector((state: RootState) => {
    const st = state as unknown as LooseState;
    return st.auth?.user || st.user?.user || st.profile?.user || st.profile?.profile || null;
  });

  const form = useAddressForm(customer);

  const [selectedAddressId, setSelectedAddressId] = useState<Id | null>(null);
  const [selectedPaymentType, setSelectedPaymentType] = useState<PaymentType>("payment");
  const [showAll, setShowAll] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [saving, setSaving] = useState(false);
  const [initialised, setInitialised] = useState(false);
  const [fetchError, setFetchError] = useState("");

  /* ----- fetch addresses once ----- */
  useEffect(() => {
    let mounted = true;

    (async () => {
      try {
        setFetchError("");
        await dispatch(fetchAddresses()).unwrap();
      } catch (err) {
        if (mounted) setFetchError(errMessage(err, "Unable to load your addresses."));
      } finally {
        if (mounted) setInitialised(true);
      }
    })();

    return () => {
      mounted = false;
    };
  }, [dispatch]);

  /* ----- always keep a valid selection (default first) ----- */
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

  const summary = useMemo(() => calcOrderPricesPreview(cartItems), [cartItems]);
  const selectedAddress = addresses.find((a) => a.id === selectedAddressId);

  // Collapsed: sirf selected address, taaki payment tak scroll kam ho
  const visibleAddresses = showAll || !selectedAddress ? addresses : [selectedAddress];
  const hiddenCount = addresses.length - 1;

  /* ----- address actions ----- */
  const handleSave = async () => {
    if (!form.validate()) {
      Toast.show({ type: "error", text1: "Please review the highlighted fields." });
      return;
    }

    try {
      setSaving(true);
      let saved: Address;

      if (form.editingId != null) {
        saved = (await dispatch(
          updateAddress({ id: form.editingId, payload: form.formData } as never)
        ).unwrap()) as unknown as Address;
        Toast.show({ type: "success", text1: "Delivery address updated" });
      } else {
        saved = (await dispatch(addAddress(form.formData as never)).unwrap()) as unknown as Address;
        Toast.show({ type: "success", text1: "New delivery address saved" });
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
      await dispatch(deleteAddress(id as never)).unwrap();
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
      await dispatch(setDefaultAddress(id as never)).unwrap();
      setSelectedAddressId(id);
      Toast.show({ type: "success", text1: "Default address updated" });
    } catch (err) {
      Toast.show({ type: "error", text1: errMessage(err, "Unable to update default address.") });
    }
  };

  /* ----- continue ----- */
  const proceed = () => {
    if (!cartItems.length) {
      Toast.show({ type: "error", text1: "Your cart is empty." });
      return;
    }
    if (!selectedAddress) {
      Toast.show({ type: "error", text1: "Select or add a delivery address." });
      return;
    }

    try {
      setIsSubmitting(true);
      dispatch(
        saveShippingSelection({
          selectedAddressId: selectedAddress.id as string,
          paymentType: selectedPaymentType,
        })
      );
      router.push((selectedPaymentType === "payment" ? ROUTES.payment : ROUTES.cod) as Href);
    } catch {
      Toast.show({ type: "error", text1: "Unable to continue with this delivery address." });
    } finally {
      setIsSubmitting(false);
    }
  };

  const continueDisabled = isSubmitting || !cartItems.length || !selectedAddress;

  const header = (
    <View style={[s.header, { paddingTop: insets.top + 8 }]}>
      <View style={s.headerRow}>
        <Pressable
          onPress={() => (router.canGoBack() ? router.back() : router.push("/"))}
          hitSlop={10}
          style={s.backBtn}
          accessibilityLabel="Go back"
        >
          <Ionicons name="arrow-back" size={20} color={T.black} />
        </Pressable>

        <View style={{ flex: 1 }}>
          <Text style={s.headerTitle}>Checkout</Text>
          <Text style={s.headerSub}>
            {summary.itemCount} {summary.itemCount === 1 ? "item" : "items"} · ₹
            {formatPrice(summary.totalPrice)}
          </Text>
        </View>

        <View style={s.secureTag}>
          <Ionicons name="lock-closed" size={12} color={T.gold} />
          <Text style={s.secureText}>SECURE</Text>
        </View>
      </View>

      <Stepper steps={STEPS} activeStep={ACTIVE_STEP} />
    </View>
  );

  if (!initialised) {
    return (
      <View style={s.root}>
        <StatusBar barStyle="dark-content" backgroundColor="#ffffff" />
        {header}
        <View style={s.center}>
          <ActivityIndicator size="large" color={T.gold} />
          <Text style={s.loadingText}>Loading your addresses…</Text>
        </View>
      </View>
    );
  }

  return (
    <View style={s.root}>
      <StatusBar barStyle="dark-content" backgroundColor="#ffffff" />
      {header}

      <ScrollView
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={s.content}
      >
        {/* ---------- 01 Delivery address ---------- */}
        <Panel step="01" title="Delivery address" meta={`${addresses.length} saved`}>
          <View style={s.quickRow}>
            <Pressable
              onPress={() => form.openNew()}
              style={({ pressed }) => [s.quickBtn, s.quickPrimary, pressed && { opacity: 0.9 }]}
            >
              <Ionicons name="add" size={19} color={T.gold} />
              <Text style={s.quickPrimaryText}>Add new</Text>
            </Pressable>

            <Pressable
              onPress={() => form.openNew({ locate: true })}
              style={({ pressed }) => [
                s.quickBtn,
                s.quickOutline,
                pressed && { backgroundColor: T.goldSoft },
              ]}
            >
              <Ionicons name="locate" size={18} color={T.goldDark} />
              <Text style={s.quickOutlineText}>Current location</Text>
            </Pressable>
          </View>

          {!!fetchError && (
            <View style={s.errorBanner}>
              <Ionicons name="alert-circle" size={18} color={UI.red} />
              <Text style={s.errorBannerText}>{fetchError}</Text>
            </View>
          )}

          {addresses.length > 0 ? (
            <>
              {visibleAddresses.map((address) => (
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

              {hiddenCount > 0 && (
                <Pressable
                  onPress={() => setShowAll((v) => !v)}
                  accessibilityRole="button"
                  style={({ pressed }) => [s.moreBtn, pressed && { backgroundColor: T.goldSoft }]}
                >
                  <Text style={s.moreText}>
                    {showAll
                      ? "Show selected only"
                      : `Change address (${hiddenCount} more)`}
                  </Text>
                  <Ionicons
                    name={showAll ? "chevron-up" : "chevron-down"}
                    size={16}
                    color={T.goldDark}
                  />
                </Pressable>
              )}
            </>
          ) : (
            !fetchError && (
              <View style={s.emptyBox}>
                <Ionicons
                  name={addressLoading ? "time-outline" : "location-outline"}
                  size={30}
                  color={T.gold}
                />
                <Text style={s.emptyTitle}>
                  {addressLoading ? "Loading addresses…" : "No saved address yet"}
                </Text>
                <Text style={s.emptyText}>
                  Add a delivery address or use your current location to continue.
                </Text>
              </View>
            )
          )}
        </Panel>

        {/* ---------- 02 Payment ---------- */}
        <Panel step="02" title="Payment method">
          <PaymentChoice
            icon="card-outline"
            title="Pay online"
            description="Card, UPI, net banking or wallet"
            badge="RECOMMENDED"
            selected={selectedPaymentType === "payment"}
            onPress={() => setSelectedPaymentType("payment")}
          />
          <PaymentChoice
            icon="cash-outline"
            title="Cash on Delivery"
            description="Pay when your order arrives"
            selected={selectedPaymentType === "cod"}
            onPress={() => setSelectedPaymentType("cod")}
          />
        </Panel>

        {/* ---------- 03 Summary ---------- */}
        <Panel step="03" title="Order summary">
          <View style={s.table}>
            <SummaryRow
              label={`Items (${summary.itemCount})`}
              value={`₹${formatPrice(summary.itemsPrice)}`}
            />
            <SummaryRow label="GST (18%)" value={`₹${formatPrice(summary.taxPrice)}`} />
            <SummaryRow
              label="Delivery"
              value={summary.shippingFee === 0 ? "FREE" : `₹${formatPrice(summary.shippingFee)}`}
              highlight={summary.shippingFee === 0}
            />
            <View style={s.totalRow}>
              <Text style={s.totalLabel}>Order total</Text>
              <Text style={s.totalValue}>₹{formatPrice(summary.totalPrice)}</Text>
            </View>
          </View>

          {summary.itemsPrice > 0 && (
            <View style={s.deliveryNote}>
              <Ionicons name="gift-outline" size={16} color={T.goldDark} />
              <Text style={s.deliveryNoteText}>
                {summary.shippingFee === 0
                  ? "You're getting free delivery on this order"
                  : `Free delivery on items above ₹${FREE_SHIPPING_THRESHOLD}`}
              </Text>
            </View>
          )}
        </Panel>

        {/* ---------- Trust ---------- */}
        <View style={s.trustRow}>
          <TrustItem icon="shield-checkmark-outline" text="Secure checkout" />
          <TrustItem icon="lock-closed-outline" text="Encrypted data" divider />
          <TrustItem icon="refresh-outline" text="Easy returns" divider />
        </View>

        <Text style={s.legal}>
          By continuing, you agree to our privacy notice and conditions of use.
        </Text>
      </ScrollView>

      {/* ---------- Sticky footer ---------- */}
      <View style={[s.footer, { paddingBottom: Math.max(insets.bottom, 12) }]}>
        <View style={[s.footerAddress, !selectedAddress && { backgroundColor: UI.redSoft }]}>
          <Ionicons
            name={selectedAddress ? "location" : "alert-circle-outline"}
            size={15}
            color={selectedAddress ? T.goldDark : UI.red}
          />
          {selectedAddress ? (
            <Text style={s.footerAddressText} numberOfLines={1}>
              Delivering to{" "}
              <Text style={{ fontWeight: "800", color: UI.ink }}>{selectedAddress.fullName}</Text>
              {" · "}
              {selectedAddress.city} {selectedAddress.pinCode}
            </Text>
          ) : (
            <Text style={[s.footerAddressText, { color: UI.red }]}>Select a delivery address</Text>
          )}
        </View>

        <View style={s.footerMain}>
          <View>
            <Text style={s.footerLabel}>TOTAL PAYABLE</Text>
            <Text style={s.footerTotal}>₹{formatPrice(summary.totalPrice)}</Text>
          </View>

          <Pressable
            onPress={proceed}
            disabled={continueDisabled}
            style={({ pressed }) => [
              s.continueBtn,
              continueDisabled && { opacity: 0.5 },
              pressed && !continueDisabled && { opacity: 0.9 },
            ]}
          >
            <Text style={s.continueText}>
              {isSubmitting
                ? "Please wait…"
                : selectedPaymentType === "payment"
                  ? "Continue to payment"
                  : "Place COD order"}
            </Text>
            <Ionicons name="arrow-forward" size={18} color={T.gold} />
          </Pressable>
        </View>
      </View>

      <AddressFormSheet form={form} saving={saving} onSave={handleSave} />
    </View>
  );
};

// ============================================================
// SMALL COMPONENTS
// ============================================================

const Stepper = ({ steps, activeStep }: { steps: string[]; activeStep: number }) => (
  <View style={s.stepper}>
    {steps.map((label, index) => {
      const done = index < activeStep;
      const active = index === activeStep;
      return (
        <View key={label} style={s.stepItem}>
          <View style={[s.stepBar, done && s.stepBarDone, active && s.stepBarActive]} />
          <View style={s.stepLabelRow}>
            {done ? (
              <Ionicons name="checkmark" size={14} color={T.goldDark} />
            ) : (
              <Text style={[s.stepNumber, active && { color: UI.ink }]}>{index + 1}.</Text>
            )}
            <Text style={[s.stepLabel, (done || active) && s.stepLabelOn]}>{label}</Text>
          </View>
        </View>
      );
    })}
  </View>
);

const Panel = ({
  step,
  title,
  meta,
  children,
}: {
  step: string;
  title: string;
  meta?: string;
  children: React.ReactNode;
}) => (
  <View style={s.panel}>
    <View style={s.panelHead}>
      <View style={s.panelStep}>
        <Text style={s.panelStepText}>{step}</Text>
      </View>
      <Text style={s.panelTitle}>{title}</Text>
      {!!meta && <Text style={s.panelMeta}>{meta}</Text>}
    </View>
    <View style={s.panelBody}>{children}</View>
  </View>
);

const PaymentChoice = ({
  icon,
  title,
  description,
  badge,
  selected,
  onPress,
}: {
  icon: IconName;
  title: string;
  description: string;
  badge?: string;
  selected: boolean;
  onPress: () => void;
}) => (
  <Pressable
    onPress={onPress}
    accessibilityRole="radio"
    accessibilityState={{ selected }}
    style={[s.payCard, selected && s.payCardOn]}
  >
    <View style={[s.payIcon, selected && s.payIconOn]}>
      <Ionicons name={icon} size={22} color={selected ? T.gold : T.goldDark} />
    </View>
    <View style={{ flex: 1 }}>
      <View style={s.payTitleRow}>
        <Text style={s.payTitle}>{title}</Text>
        {!!badge && (
          <View style={s.badge}>
            <Text style={s.badgeText}>{badge}</Text>
          </View>
        )}
      </View>
      <Text style={s.payDesc}>{description}</Text>
    </View>
    <View style={[s.check, selected && s.checkOn]}>
      {selected && <Ionicons name="checkmark" size={14} color="#fff" />}
    </View>
  </Pressable>
);

const SummaryRow = ({
  label,
  value,
  highlight = false,
}: {
  label: string;
  value: string;
  highlight?: boolean;
}) => (
  <View style={s.summaryRow}>
    <Text style={s.summaryLabel}>{label}</Text>
    <Text style={[s.summaryValue, highlight && { color: T.goldDark, fontWeight: "800" }]}>
      {value}
    </Text>
  </View>
);

const TrustItem = ({
  icon,
  text,
  divider,
}: {
  icon: IconName;
  text: string;
  divider?: boolean;
}) => (
  <View style={[s.trustItem, divider && s.trustDivider]}>
    <Ionicons name={icon} size={20} color={T.goldDark} />
    <Text style={s.trustText}>{text}</Text>
  </View>
);

// ============================================================
// EXPORT (protected)
// ============================================================
const ShippingScreen = () => (
  <ProtectedRoute redirectTo={{ pathname: "/login", params: { redirect: "/shipping" } }}>
    <ShippingScreenContent />
  </ProtectedRoute>
);

export default ShippingScreen;

// ============================================================
// STYLES
// ============================================================
const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: T.bg },
  center: { flex: 1, alignItems: "center", justifyContent: "center", gap: 12 },
  loadingText: { fontSize: 13, color: UI.muted },

  /* header */
  header: {
    backgroundColor: "#fff",
    paddingHorizontal: 12,
    paddingBottom: 10,
    borderBottomWidth: 1,
    borderBottomColor: T.border,
  },
  headerRow: { flexDirection: "row", alignItems: "center", gap: 12 },
  backBtn: {
    width: 40,
    height: 40,
    borderRadius: R,
    borderWidth: 1,
    borderColor: T.border,
    alignItems: "center",
    justifyContent: "center",
  },
  headerTitle: { fontSize: 19, fontWeight: "800", color: UI.ink },
  headerSub: { marginTop: 1, fontSize: 12, color: UI.muted },
  secureTag: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: R,
    backgroundColor: T.black,
  },
  secureText: { fontSize: 10.5, fontWeight: "800", color: "#fff", letterSpacing: 0.8 },

  /* stepper */
  stepper: { marginTop: 12, flexDirection: "row", gap: 4 },
  stepItem: { flex: 1 },
  stepBar: { height: 4, borderRadius: R, backgroundColor: T.borderSoft },
  stepBarDone: { backgroundColor: T.gold },
  stepBarActive: { backgroundColor: T.black },
  stepLabelRow: {
    marginTop: 6,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 4,
  },
  stepNumber: { fontSize: 12, fontWeight: "800", color: UI.faint },
  stepLabel: { fontSize: 12, fontWeight: "600", color: UI.faint },
  stepLabelOn: { color: UI.ink, fontWeight: "800" },

  content: { padding: 12, paddingBottom: 20, gap: 12 },

  /* panel */
  panel: {
    backgroundColor: "#fff",
    borderRadius: R,
    borderWidth: 1,
    borderColor: T.border,
  },
  panelHead: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    padding: 12,
    borderBottomWidth: 1,
    borderBottomColor: T.borderSoft,
  },
  panelStep: {
    paddingHorizontal: 7,
    paddingVertical: 3,
    borderRadius: R,
    backgroundColor: T.black,
  },
  panelStepText: { fontSize: 11, fontWeight: "800", color: T.gold },
  panelTitle: {
    flex: 1,
    fontSize: 13,
    fontWeight: "800",
    color: UI.ink,
    textTransform: "uppercase",
    letterSpacing: 0.8,
  },
  panelMeta: { fontSize: 12, fontWeight: "600", color: UI.muted },
  panelBody: { padding: 12, gap: 10 },

  /* address */
  quickRow: { flexDirection: "row", gap: 10 },
  quickBtn: {
    flex: 1,
    height: 46,
    borderRadius: R,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
  },
  quickPrimary: { backgroundColor: T.black },
  quickPrimaryText: { fontSize: 13.5, fontWeight: "800", color: "#fff" },
  quickOutline: { backgroundColor: "#fff", borderWidth: 1, borderColor: T.gold },
  quickOutlineText: { fontSize: 13.5, fontWeight: "800", color: T.goldDark },
  moreBtn: {
    height: 42,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    borderRadius: R,
    borderWidth: 1,
    borderStyle: "dashed",
    borderColor: T.gold,
  },
  moreText: { fontSize: 13, fontWeight: "800", color: T.goldDark },
  errorBanner: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    padding: 12,
    borderRadius: R,
    backgroundColor: UI.redSoft,
    borderWidth: 1,
    borderColor: UI.redLine,
  },
  errorBannerText: { flex: 1, fontSize: 13, color: UI.red },
  emptyBox: {
    alignItems: "center",
    borderRadius: R,
    borderWidth: 1,
    borderStyle: "dashed",
    borderColor: T.goldLine,
    backgroundColor: T.goldTint,
    paddingVertical: 24,
    paddingHorizontal: 20,
  },
  emptyTitle: { marginTop: 10, fontSize: 15, fontWeight: "800", color: UI.ink },
  emptyText: { marginTop: 4, fontSize: 13, lineHeight: 19, color: UI.muted, textAlign: "center" },

  /* payment */
  payCard: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    padding: 12,
    borderRadius: R,
    borderWidth: 1,
    borderColor: T.border,
    backgroundColor: "#fff",
  },
  payCardOn: { borderColor: T.gold, backgroundColor: T.goldTint },
  payIcon: {
    width: 44,
    height: 44,
    borderRadius: R,
    backgroundColor: T.goldSoft,
    alignItems: "center",
    justifyContent: "center",
  },
  payIconOn: { backgroundColor: T.black },
  payTitleRow: { flexDirection: "row", alignItems: "center", flexWrap: "wrap", gap: 8 },
  payTitle: { fontSize: 14.5, fontWeight: "800", color: UI.ink },
  payDesc: { marginTop: 2, fontSize: 12, color: UI.muted },
  badge: { paddingHorizontal: 6, paddingVertical: 2, borderRadius: R, backgroundColor: "#f6e9c4" },
  badgeText: { fontSize: 9.5, fontWeight: "800", color: T.goldDark, letterSpacing: 0.5 },
  check: {
    width: 22,
    height: 22,
    borderRadius: R,
    borderWidth: 1.5,
    borderColor: "#d6d0c2",
    alignItems: "center",
    justifyContent: "center",
  },
  checkOn: { backgroundColor: T.gold, borderColor: T.gold },

  /* summary */
  table: { borderRadius: R, borderWidth: 1, borderColor: T.border },
  summaryRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 12,
    paddingVertical: 11,
    borderBottomWidth: 1,
    borderBottomColor: T.borderSoft,
  },
  summaryLabel: { fontSize: 13.5, color: UI.muted },
  summaryValue: { fontSize: 13.5, fontWeight: "700", color: UI.ink },
  totalRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    padding: 12,
    backgroundColor: T.black,
  },
  totalLabel: { fontSize: 14, fontWeight: "800", color: "#fff" },
  totalValue: { fontSize: 19, fontWeight: "800", color: T.gold },
  deliveryNote: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    padding: 10,
    borderRadius: R,
    backgroundColor: T.goldSoft,
    borderWidth: 1,
    borderColor: T.goldLine,
  },
  deliveryNoteText: { flex: 1, fontSize: 12, fontWeight: "700", color: T.goldDark },

  /* trust */
  trustRow: {
    flexDirection: "row",
    backgroundColor: "#fff",
    borderRadius: R,
    borderWidth: 1,
    borderColor: T.border,
  },
  trustItem: { flex: 1, alignItems: "center", gap: 6, paddingVertical: 12 },
  trustDivider: { borderLeftWidth: 1, borderLeftColor: T.borderSoft },
  trustText: { fontSize: 11, fontWeight: "700", color: UI.muted, textAlign: "center" },
  legal: { textAlign: "center", fontSize: 11, lineHeight: 16, color: UI.faint },

  /* footer */
  footer: {
    paddingHorizontal: 12,
    paddingTop: 10,
    backgroundColor: "#fff",
    borderTopWidth: 1,
    borderTopColor: T.border,
    elevation: 8,
  },
  footerAddress: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    marginBottom: 10,
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderRadius: R,
    backgroundColor: T.goldSoft,
  },
  footerAddressText: { flex: 1, fontSize: 12, color: UI.muted },
  footerMain: { flexDirection: "row", alignItems: "center", gap: 14 },
  footerLabel: { fontSize: 10, fontWeight: "800", color: UI.muted, letterSpacing: 0.6 },
  footerTotal: { fontSize: 19, fontWeight: "800", color: UI.ink },
  continueBtn: {
    flex: 1,
    height: 52,
    borderRadius: R,
    backgroundColor: T.black,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
  },
  continueText: { fontSize: 14.5, fontWeight: "800", color: "#fff" },
});