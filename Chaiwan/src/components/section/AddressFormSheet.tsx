/**
 * Shared address UI for Address Manager + Shipping screens.
 * Put this file at: src/components/section/AddressFormSheet.tsx
 */
import React, { useCallback, useMemo, useState } from "react";
import {
  ActivityIndicator,
  FlatList,
  KeyboardAvoidingView,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
  type StyleProp,
  type TextInputProps,
  type ViewStyle,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import * as Location from "expo-location";
import Toast from "react-native-toast-message";

/* =========================================================
   THEME
========================================================= */

// Chai-Wan logo palette: white + black + gold.
// green/greenDark/... naam purane hain (baaki screens inhe import karti hain), values ab gold hain.
export const UI = {
  green: "#c2912a",
  greenDark: "#9a7019",
  greenSoft: "#fbf4e3",
  greenLine: "#ecd9a8",
  black: "#111111",
  bg: "#f7f5ef",
  card: "#ffffff",
  border: "#e2ddcf",
  borderSoft: "#eeebe1",
  ink: "#16140f",
  body: "#403c33",
  muted: "#756f62",
  faint: "#a39c8c",
  red: "#d93a3a",
  redSoft: "#fdeeee",
  redLine: "#f5c6c6",
  field: "#fbfaf6",
};

// Corner shape: 0 = bilkul sharp rectangle. Halka soft chahiye to 4 ya 6 kar do.
const R = 0;

type IconName = React.ComponentProps<typeof Ionicons>["name"];

/* =========================================================
   TYPES
========================================================= */

export type Id = string | number;
export type AddressType = "Home" | "Office" | "Other";

export interface Address {
  id: Id;
  fullName: string;
  phoneNo: string;
  alternatePhoneNo?: string;
  pinCode: string;
  address: string;
  landmark?: string;
  city: string;
  state: string;
  country: string;
  addressType: AddressType;
  deliveryInstructions?: string;
  isDefault?: boolean;
}

export interface AddressForm {
  fullName: string;
  phoneNo: string;
  alternatePhoneNo: string;
  pinCode: string;
  address: string;
  landmark: string;
  city: string;
  state: string;
  country: string;
  addressType: AddressType;
  deliveryInstructions: string;
  isDefault: boolean;
}

export type FormErrors = Partial<Record<keyof AddressForm, string>>;

export interface CustomerLike {
  name?: string;
  fullName?: string;
  phoneNumber?: string | number;
  alternatePhoneNumber?: string | number;
  phone?: string | number;
  mobile?: string | number;
}

interface Option {
  label: string;
  value: string;
}

/* =========================================================
   CONSTANTS + HELPERS
========================================================= */

export const blankAddress: AddressForm = {
  fullName: "",
  phoneNo: "",
  alternatePhoneNo: "",
  pinCode: "",
  address: "",
  landmark: "",
  city: "",
  state: "",
  country: "IN",
  addressType: "Home",
  deliveryInstructions: "",
  isDefault: false,
};

const INDIAN_STATES = [
  "Andhra Pradesh", "Arunachal Pradesh", "Assam", "Bihar", "Chhattisgarh",
  "Delhi", "Goa", "Gujarat", "Haryana", "Himachal Pradesh", "Jharkhand",
  "Karnataka", "Kerala", "Madhya Pradesh", "Maharashtra", "Manipur",
  "Meghalaya", "Mizoram", "Nagaland", "Odisha", "Punjab", "Rajasthan",
  "Tamil Nadu", "Telangana", "Uttar Pradesh", "Uttarakhand", "West Bengal",
];

const STATE_OPTIONS: Option[] = INDIAN_STATES.map((s) => ({ label: s, value: s }));

const COUNTRY_OPTIONS: Option[] = [
  { label: "India", value: "IN" },
  { label: "United States", value: "US" },
  { label: "Canada", value: "CA" },
  { label: "France", value: "FR" },
  { label: "Germany", value: "DE" },
];

const ADDRESS_TYPES: { type: AddressType; icon: IconName }[] = [
  { type: "Home", icon: "home-outline" },
  { type: "Office", icon: "briefcase-outline" },
  { type: "Other", icon: "location-outline" },
];

export const typeIcon = (type?: string): IconName =>
  type === "Office" ? "briefcase-outline" : type === "Home" ? "home-outline" : "location-outline";

export const getCountryLabel = (code: string) =>
  COUNTRY_OPTIONS.find((c) => c.value === code)?.label ?? code;

export const errMessage = (err: unknown, fallback: string): string =>
  typeof err === "string" ? err : (err as { message?: string })?.message || fallback;

const matchState = (region?: string | null) => {
  if (!region) return "";
  const r = region.toLowerCase().replace(/^nct of /, "").trim();
  return (
    INDIAN_STATES.find((s) => s.toLowerCase() === r) ||
    INDIAN_STATES.find((s) => r.includes(s.toLowerCase()) || s.toLowerCase().includes(r)) ||
    ""
  );
};

const PHONE_RE = /^[6-9]\d{9}$/;
const PIN_RE = /^[1-9][0-9]{5}$/;

/* =========================================================
   HOOK: form state + validation + current location
========================================================= */

export function useAddressForm(customer: CustomerLike | null) {
  const [open, setOpen] = useState(false);
  const [editingId, setEditingId] = useState<Id | null>(null);
  const [formData, setFormData] = useState<AddressForm>(blankAddress);
  const [errors, setErrors] = useState<FormErrors>({});
  const [locationLoading, setLocationLoading] = useState(false);

  const prefilled = useCallback(
    (): AddressForm => ({
      ...blankAddress,
      fullName: customer?.name || customer?.fullName || "",
      phoneNo: String(customer?.phoneNumber || customer?.phone || customer?.mobile || ""),
      alternatePhoneNo: String(customer?.alternatePhoneNumber || ""),
    }),
    [customer]
  );

  const setField = <K extends keyof AddressForm>(name: K, value: AddressForm[K]) => {
    if (
      (name === "phoneNo" || name === "alternatePhoneNo" || name === "pinCode") &&
      typeof value === "string" &&
      !/^\d*$/.test(value)
    ) {
      return;
    }
    setFormData((cur) => ({ ...cur, [name]: value }));
    setErrors((cur) => (cur[name] ? { ...cur, [name]: "" } : cur));
  };

  const validate = (): boolean => {
    const a = formData;
    const next: FormErrors = {};

    if (!a.fullName.trim()) next.fullName = "Enter the recipient's full name";

    if (!a.phoneNo.trim()) next.phoneNo = "Enter a mobile number";
    else if (!PHONE_RE.test(a.phoneNo)) next.phoneNo = "Enter a valid 10-digit mobile number";

    if (a.alternatePhoneNo && !PHONE_RE.test(a.alternatePhoneNo)) {
      next.alternatePhoneNo = "Enter a valid 10-digit mobile number";
    }

    if (!a.pinCode.trim()) next.pinCode = "Enter a PIN code";
    else if (!PIN_RE.test(a.pinCode)) next.pinCode = "Enter a valid 6-digit PIN code";

    if (!a.address.trim()) next.address = "Enter house/building and street details";
    if (!a.city.trim()) next.city = "Enter a city";
    if (!a.state.trim()) next.state = "Select a state";
    if (!a.country.trim()) next.country = "Select a country";

    setErrors(next);
    return Object.keys(next).length === 0;
  };

  const fillFromLocation = async () => {
    try {
      setLocationLoading(true);

      const permission = await Location.requestForegroundPermissionsAsync();
      if (!permission.granted) {
        Toast.show({
          type: "error",
          text1: "Location permission denied",
          text2: "Allow location access and try again.",
        });
        return;
      }

      const position = await Location.getCurrentPositionAsync({
        accuracy: Location.Accuracy.High,
      });

      const [place] = await Location.reverseGeocodeAsync({
        latitude: position.coords.latitude,
        longitude: position.coords.longitude,
      });

      if (!place) throw new Error("Unable to find your address. Please enter it manually.");

      const line1 =
        [place.streetNumber, place.street].filter(Boolean).join(" ").trim() || place.name || "";
      const area = place.district || place.city || place.subregion || "";
      const postal = String(place.postalCode || "").replace(/\D/g, "");
      const country = COUNTRY_OPTIONS.some((c) => c.value === place.isoCountryCode)
        ? (place.isoCountryCode as string)
        : "IN";

      setFormData((cur) => ({
        ...cur,
        address: line1 || cur.address,
        landmark: place.district || place.subregion || cur.landmark,
        city: place.city || place.subregion || cur.city,
        state: matchState(place.region) || cur.state,
        pinCode: PIN_RE.test(postal) ? postal : cur.pinCode,
        country,
      }));
      setErrors((cur) => ({ ...cur, address: "", city: "", state: "", pinCode: "" }));

      Toast.show({
        type: "success",
        text1: `Location added${area ? `: ${area}` : ""}`,
        text2: "Please review the details before saving.",
      });
    } catch (error: any) {
      Toast.show({
        type: "error",
        text1: error?.message || "Could not get your location. Enter it manually.",
      });
    } finally {
      setLocationLoading(false);
    }
  };

  const openNew = (opts?: { locate?: boolean }) => {
    setEditingId(null);
    setErrors({});
    setFormData(prefilled());
    setOpen(true);
    if (opts?.locate) fillFromLocation();
  };

  const openEdit = (a: Address) => {
    setEditingId(a.id);
    setErrors({});
    setFormData({
      ...blankAddress,
      ...a,
      alternatePhoneNo: a.alternatePhoneNo ?? "",
      landmark: a.landmark ?? "",
      deliveryInstructions: a.deliveryInstructions ?? "",
      isDefault: Boolean(a.isDefault),
    });
    setOpen(true);
  };

  const close = () => {
    setOpen(false);
    setEditingId(null);
    setErrors({});
  };

  return {
    open,
    editingId,
    formData,
    errors,
    locationLoading,
    setField,
    validate,
    fillFromLocation,
    openNew,
    openEdit,
    close,
  };
}

export type AddressFormController = ReturnType<typeof useAddressForm>;

/* =========================================================
   ADDRESS CARD
========================================================= */

export function AddressCard({
  address,
  selected,
  onSelect,
  onEdit,
  onDelete,
  onSetDefault,
}: {
  address: Address;
  selected: boolean;
  onSelect: () => void;
  onEdit: () => void;
  onDelete: () => void;
  onSetDefault: () => void;
}) {
  const line1 = [address.address, address.landmark].filter(Boolean).join(", ");
  const line2 = `${address.city}, ${address.state} - ${address.pinCode}`;

  return (
    <View style={[c.card, selected && c.cardSelected]}>
      {selected && <View style={c.accent} />}

      <Pressable
        onPress={onSelect}
        accessibilityRole="radio"
        accessibilityState={{ selected }}
        style={c.cardMain}
      >
        <View style={[c.typeIcon, selected && c.typeIconSelected]}>
          <Ionicons name={typeIcon(address.addressType)} size={20} color={UI.green} />
        </View>

        <View style={{ flex: 1, minWidth: 0 }}>
          <Text style={c.name} numberOfLines={1}>
            {address.fullName}
          </Text>

          <View style={c.pillRow}>
            <View style={c.pill}>
              <Text style={c.pillText}>{address.addressType}</Text>
            </View>
            {address.isDefault && (
              <View style={[c.pill, c.pillDefault]}>
                <Ionicons name="star" size={10} color={UI.greenDark} />
                <Text style={[c.pillText, { color: UI.greenDark }]}>Default</Text>
              </View>
            )}
          </View>

          <Text style={[c.addrText, { marginTop: 8 }]}>{line1}</Text>
          <Text style={c.addrText}>{line2}</Text>
          <Text style={[c.addrText, { color: UI.muted }]}>{getCountryLabel(address.country)}</Text>

          <View style={c.phoneRow}>
            <Ionicons name="call-outline" size={14} color={UI.muted} />
            <Text style={c.phoneText} numberOfLines={1}>
              +91 {address.phoneNo}
              {address.alternatePhoneNo ? `  ·  +91 ${address.alternatePhoneNo}` : ""}
            </Text>
          </View>
        </View>

        <View style={[c.check, selected && c.checkOn]}>
          {selected && <Ionicons name="checkmark" size={14} color="#fff" />}
        </View>
      </Pressable>

      <View style={[c.actions, selected && { borderTopColor: UI.greenLine }]}>
        <CardAction icon="create-outline" label="Edit" color={UI.greenDark} onPress={onEdit} />
        <CardAction icon="trash-outline" label="Remove" color={UI.red} onPress={onDelete} divider />
        {!address.isDefault && (
          <CardAction
            icon="star-outline"
            label="Set default"
            color={UI.muted}
            onPress={onSetDefault}
            divider
          />
        )}
      </View>
    </View>
  );
}

function CardAction({
  icon,
  label,
  color,
  onPress,
  divider,
}: {
  icon: IconName;
  label: string;
  color: string;
  onPress: () => void;
  divider?: boolean;
}) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      style={({ pressed }) => [
        c.actionBtn,
        divider && c.actionDivider,
        pressed && { backgroundColor: UI.greenSoft },
      ]}
    >
      <Ionicons name={icon} size={16} color={color} />
      <Text style={[c.actionText, { color }]}>{label}</Text>
    </Pressable>
  );
}

/* =========================================================
   FORM (rectangle modal, chaaron side se)
========================================================= */

export function AddressFormSheet({
  form,
  saving,
  onSave,
}: {
  form: AddressFormController;
  saving: boolean;
  onSave: () => void;
}) {
  const insets = useSafeAreaInsets();
  const [picker, setPicker] = useState<null | "state" | "country">(null);
  const { formData, errors, setField } = form;
  const editing = form.editingId != null;

  const required = [
    !!formData.fullName.trim(),
    PHONE_RE.test(formData.phoneNo),
    PIN_RE.test(formData.pinCode),
    !!formData.city.trim(),
    !!formData.address.trim(),
    !!formData.state,
    !!formData.country,
  ];
  const done = required.filter(Boolean).length;
  const errorCount = Object.values(errors).filter(Boolean).length;

  return (
    <Modal
      visible={form.open}
      transparent
      animationType="slide"
      statusBarTranslucent
      onRequestClose={form.close}
    >
      <KeyboardAvoidingView style={f.backdrop} behavior="padding">
        <View
          style={[
            f.frame,
            { paddingTop: insets.top + 10, paddingBottom: Math.max(insets.bottom, 10) },
          ]}
        >
          <View style={f.panel}>
            {/* header */}
            <View style={f.header}>
              <View style={f.headerIcon}>
                <Ionicons name={editing ? "create-outline" : "location"} size={20} color={UI.green} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={f.headerTitle}>
                  {editing ? "Edit address" : "Add delivery address"}
                </Text>
                <Text style={f.headerSub}>
                  {done} of {required.length} required fields done
                </Text>
              </View>
              <Pressable
                onPress={form.close}
                hitSlop={10}
                accessibilityLabel="Close"
                style={f.closeBtn}
              >
                <Ionicons name="close" size={20} color="#fff" />
              </Pressable>
            </View>

            {/* progress */}
            <View style={f.progressTrack}>
              <View style={[f.progressFill, { width: `${(done / required.length) * 100}%` }]} />
            </View>

            <ScrollView
              keyboardShouldPersistTaps="handled"
              showsVerticalScrollIndicator={false}
              contentContainerStyle={f.body}
              style={f.scroll}
            >
              {/* current location */}
              <Pressable
                onPress={form.fillFromLocation}
                disabled={form.locationLoading}
                style={({ pressed }) => [f.locateCard, pressed && { opacity: 0.85 }]}
              >
                <View style={f.locateIcon}>
                  {form.locationLoading ? (
                    <ActivityIndicator size="small" color={UI.green} />
                  ) : (
                    <Ionicons name="locate" size={22} color={UI.green} />
                  )}
                </View>
                <View style={f.locateBody}>
                  <Text style={f.locateTitle}>
                    {form.locationLoading ? "Finding your location…" : "Use current location"}
                  </Text>
                  <Text style={f.locateSub}>Auto-fill address, city, state and PIN</Text>
                </View>
                <Ionicons
                  name="arrow-forward"
                  size={18}
                  color={UI.greenDark}
                  style={{ marginRight: 14 }}
                />
              </Pressable>

              {/* ---- Contact ---- */}
              <Section step="01" title="Contact details">
                <TextField
                  label="Full name"
                  required
                  icon="person-outline"
                  error={errors.fullName}
                  value={formData.fullName}
                  onChangeText={(v) => setField("fullName", v)}
                  placeholder="First and last name"
                  autoCapitalize="words"
                  autoComplete="name"
                />

                <TextField
                  label="Mobile number"
                  required
                  prefix="+91"
                  valid={PHONE_RE.test(formData.phoneNo)}
                  error={errors.phoneNo}
                  value={formData.phoneNo}
                  onChangeText={(v) => setField("phoneNo", v)}
                  placeholder="10-digit mobile number"
                  keyboardType="phone-pad"
                  maxLength={10}
                />

                <TextField
                  label="Alternate mobile"
                  hint="Optional"
                  prefix="+91"
                  valid={PHONE_RE.test(formData.alternatePhoneNo)}
                  error={errors.alternatePhoneNo}
                  value={formData.alternatePhoneNo}
                  onChangeText={(v) => setField("alternatePhoneNo", v)}
                  placeholder="10-digit alternate number"
                  keyboardType="phone-pad"
                  maxLength={10}
                />
              </Section>

              {/* ---- Address ---- */}
              <Section step="02" title="Delivery address">
                <View style={f.row2}>
                  <TextField
                    containerStyle={{ flex: 1 }}
                    label="PIN code"
                    required
                    valid={PIN_RE.test(formData.pinCode)}
                    error={errors.pinCode}
                    value={formData.pinCode}
                    onChangeText={(v) => setField("pinCode", v)}
                    placeholder="6-digit PIN"
                    keyboardType="number-pad"
                    maxLength={6}
                  />
                  <TextField
                    containerStyle={{ flex: 1 }}
                    label="Town / City"
                    required
                    error={errors.city}
                    value={formData.city}
                    onChangeText={(v) => setField("city", v)}
                    placeholder="City"
                  />
                </View>

                <TextField
                  label="Flat, House no., Building"
                  required
                  icon="home-outline"
                  error={errors.address}
                  value={formData.address}
                  onChangeText={(v) => setField("address", v)}
                  placeholder="Enter complete address"
                />

                <TextField
                  label="Area, Street, Sector, Village"
                  icon="navigate-outline"
                  value={formData.landmark}
                  onChangeText={(v) => setField("landmark", v)}
                  placeholder="Area, street or landmark"
                />

                <SelectField
                  label="State"
                  required
                  icon="flag-outline"
                  value={formData.state}
                  placeholder="Choose a state"
                  error={errors.state}
                  onPress={() => setPicker("state")}
                />

                <SelectField
                  label="Country / Region"
                  required
                  icon="globe-outline"
                  value={formData.country ? getCountryLabel(formData.country) : ""}
                  placeholder="Choose a country"
                  error={errors.country}
                  onPress={() => setPicker("country")}
                />
              </Section>

              {/* ---- Preferences ---- */}
              <Section step="03" title="Preferences">
                <View>
                  <Text style={[f.label, { marginBottom: 8 }]}>Save address as</Text>
                  <View style={f.typeRow}>
                    {ADDRESS_TYPES.map(({ type, icon }, index) => {
                      const active = formData.addressType === type;
                      return (
                        <Pressable
                          key={type}
                          onPress={() => setField("addressType", type)}
                          accessibilityRole="radio"
                          accessibilityState={{ selected: active }}
                          style={[
                            f.typeChip,
                            index > 0 && f.typeDivider,
                            active && f.typeChipActive,
                          ]}
                        >
                          <Ionicons name={icon} size={18} color={active ? UI.green : UI.muted} />
                          <Text style={[f.typeText, active && { color: "#fff" }]}>{type}</Text>
                        </Pressable>
                      );
                    })}
                  </View>
                </View>

                <TextField
                  label="Delivery instructions"
                  hint="Optional"
                  value={formData.deliveryInstructions}
                  onChangeText={(v) => setField("deliveryInstructions", v)}
                  placeholder="Preferred time or access instructions"
                  multiline
                  numberOfLines={3}
                  textAlignVertical="top"
                />

                <View style={f.defaultRow}>
                  <View style={{ flex: 1 }}>
                    <Text style={f.defaultTitle}>Make this my default address</Text>
                    <Text style={f.defaultSub}>Selected automatically on future orders.</Text>
                  </View>
                  <Switch
                    value={formData.isDefault}
                    onValueChange={(v) => setField("isDefault", v)}
                    trackColor={{ true: UI.greenLine, false: UI.border }}
                    thumbColor={formData.isDefault ? UI.green : "#fff"}
                  />
                </View>
              </Section>
            </ScrollView>

            {/* error summary */}
            {errorCount > 0 && (
              <View style={f.errorBanner}>
                <Ionicons name="alert-circle" size={16} color={UI.red} />
                <Text style={f.errorBannerText}>
                  {errorCount === 1 ? "1 field needs" : `${errorCount} fields need`} attention
                </Text>
              </View>
            )}

            {/* footer */}
            <View style={f.footer}>
              <Pressable
                onPress={form.close}
                disabled={saving}
                style={({ pressed }) => [f.cancelBtn, pressed && { backgroundColor: UI.field }]}
              >
                <Text style={f.cancelText}>Cancel</Text>
              </Pressable>
              <Pressable
                onPress={onSave}
                disabled={saving}
                style={({ pressed }) => [
                  f.saveBtn,
                  saving && { opacity: 0.6 },
                  pressed && { opacity: 0.9 },
                ]}
              >
                {saving ? (
                  <ActivityIndicator size="small" color={UI.green} />
                ) : (
                  <Ionicons name="checkmark" size={19} color={UI.green} />
                )}
                <Text style={f.saveText}>
                  {saving ? "Saving…" : editing ? "Update address" : "Save address"}
                </Text>
              </Pressable>
            </View>
          </View>
        </View>

        <OptionPicker
          visible={picker === "state"}
          title="Choose a state"
          options={STATE_OPTIONS}
          value={formData.state}
          searchable
          onClose={() => setPicker(null)}
          onSelect={(v) => {
            setField("state", v);
            setPicker(null);
          }}
        />
        <OptionPicker
          visible={picker === "country"}
          title="Choose a country"
          options={COUNTRY_OPTIONS}
          value={formData.country}
          onClose={() => setPicker(null)}
          onSelect={(v) => {
            setField("country", v);
            setPicker(null);
          }}
        />
      </KeyboardAvoidingView>
    </Modal>
  );
}

/* =========================================================
   FORM PARTS
========================================================= */

const Section = ({
  step,
  title,
  children,
}: {
  step: string;
  title: string;
  children: React.ReactNode;
}) => (
  <View style={f.section}>
    <View style={f.sectionHead}>
      <View style={f.stepBox}>
        <Text style={f.stepText}>{step}</Text>
      </View>
      <Text style={f.sectionText}>{title}</Text>
    </View>
    <View style={f.sectionBody}>{children}</View>
  </View>
);

type TextFieldProps = TextInputProps & {
  label: string;
  required?: boolean;
  hint?: string;
  error?: string;
  icon?: IconName;
  prefix?: string;
  valid?: boolean;
  containerStyle?: StyleProp<ViewStyle>;
};

function TextField({
  label,
  required,
  hint,
  error,
  icon,
  prefix,
  valid,
  containerStyle,
  multiline,
  style,
  onFocus,
  onBlur,
  ...rest
}: TextFieldProps) {
  const [focused, setFocused] = useState(false);

  return (
    <View style={containerStyle}>
      <View style={f.labelRow}>
        <Text style={f.label}>
          {label}
          {required && <Text style={{ color: UI.red }}> *</Text>}
        </Text>
        {!!hint && <Text style={f.hint}>{hint}</Text>}
      </View>

      <View
        style={[
          f.box,
          multiline && f.boxMulti,
          focused && f.boxFocused,
          !!error && f.boxError,
        ]}
      >
        {!!icon && <Ionicons name={icon} size={18} color={focused ? UI.green : UI.faint} />}
        {!!prefix && (
          <View style={f.prefixWrap}>
            <Text style={f.prefixText}>{prefix}</Text>
          </View>
        )}
        <TextInput
          {...rest}
          multiline={multiline}
          placeholderTextColor={UI.faint}
          selectionColor={UI.green}
          onFocus={(e) => {
            setFocused(true);
            onFocus?.(e);
          }}
          onBlur={(e) => {
            setFocused(false);
            onBlur?.(e);
          }}
          style={[f.input, multiline && f.inputMulti, style]}
        />
        {!!valid && !error && <Ionicons name="checkmark" size={18} color={UI.green} />}
      </View>

      {!!error && <FieldError text={error} />}
    </View>
  );
}

function SelectField({
  label,
  required,
  icon,
  value,
  placeholder,
  error,
  onPress,
}: {
  label: string;
  required?: boolean;
  icon: IconName;
  value: string;
  placeholder: string;
  error?: string;
  onPress: () => void;
}) {
  return (
    <View>
      <View style={f.labelRow}>
        <Text style={f.label}>
          {label}
          {required && <Text style={{ color: UI.red }}> *</Text>}
        </Text>
      </View>
      <Pressable onPress={onPress} accessibilityRole="button" style={[f.box, !!error && f.boxError]}>
        <Ionicons name={icon} size={18} color={UI.faint} />
        <Text style={[f.input, !value && { color: UI.faint }]} numberOfLines={1}>
          {value || placeholder}
        </Text>
        <Ionicons name="chevron-down" size={18} color={UI.faint} />
      </Pressable>
      {!!error && <FieldError text={error} />}
    </View>
  );
}

const FieldError = ({ text }: { text: string }) => (
  <View style={f.errorRow}>
    <Ionicons name="alert-circle" size={13} color={UI.red} />
    <Text style={f.errorText}>{text}</Text>
  </View>
);

function OptionPicker({
  visible,
  title,
  options,
  value,
  searchable,
  onSelect,
  onClose,
}: {
  visible: boolean;
  title: string;
  options: Option[];
  value: string;
  searchable?: boolean;
  onSelect: (value: string) => void;
  onClose: () => void;
}) {
  const [query, setQuery] = useState("");

  const data = useMemo(() => {
    const q = query.trim().toLowerCase();
    return q ? options.filter((o) => o.label.toLowerCase().includes(q)) : options;
  }, [options, query]);

  const close = () => {
    setQuery("");
    onClose();
  };

  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      statusBarTranslucent
      onRequestClose={close}
    >
      <View style={p.backdrop}>
        <Pressable style={StyleSheet.absoluteFill} onPress={close} />

        <View style={p.panel}>
          <View style={p.header}>
            <Text style={p.title}>{title}</Text>
            <Pressable onPress={close} hitSlop={10} accessibilityLabel="Close" style={f.closeBtn}>
              <Ionicons name="close" size={20} color="#fff" />
            </Pressable>
          </View>

          {searchable && (
            <View style={p.searchWrap}>
              <View style={f.box}>
                <Ionicons name="search" size={18} color={UI.faint} />
                <TextInput
                  value={query}
                  onChangeText={setQuery}
                  placeholder="Search"
                  placeholderTextColor={UI.faint}
                  selectionColor={UI.green}
                  style={f.input}
                />
                {!!query && (
                  <Pressable onPress={() => setQuery("")} hitSlop={8}>
                    <Ionicons name="close" size={18} color={UI.faint} />
                  </Pressable>
                )}
              </View>
            </View>
          )}

          <FlatList
            data={data}
            keyExtractor={(o) => o.value}
            keyboardShouldPersistTaps="handled"
            style={{ flexGrow: 0, flexShrink: 1 }}
            ListEmptyComponent={<Text style={p.empty}>No results found</Text>}
            renderItem={({ item }) => {
              const active = item.value === value;
              return (
                <Pressable
                  onPress={() => {
                    setQuery("");
                    onSelect(item.value);
                  }}
                  android_ripple={{ color: "rgba(194,145,42,0.15)" }}
                  style={[p.option, active && p.optionActive]}
                >
                  <Text style={[p.optionText, active && p.optionTextActive]}>{item.label}</Text>
                  {active && <Ionicons name="checkmark" size={20} color={UI.green} />}
                </Pressable>
              );
            }}
          />
        </View>
      </View>
    </Modal>
  );
}

/* =========================================================
   STYLES
========================================================= */

const c = StyleSheet.create({
  card: {
    backgroundColor: UI.card,
    borderRadius: R,
    borderWidth: 1,
    borderColor: UI.border,
    overflow: "hidden",
  },
  cardSelected: { borderColor: UI.green, backgroundColor: "#fffcf5" },
  accent: { height: 3, backgroundColor: UI.green },
  cardMain: { flexDirection: "row", alignItems: "flex-start", gap: 12, padding: 14 },
  typeIcon: {
    width: 42,
    height: 42,
    borderRadius: R,
    backgroundColor: UI.greenSoft,
    borderWidth: 1,
    borderColor: UI.greenLine,
    alignItems: "center",
    justifyContent: "center",
  },
  typeIconSelected: { backgroundColor: UI.black, borderColor: UI.black },
  name: { fontSize: 15.5, fontWeight: "800", color: UI.ink },
  pillRow: { marginTop: 5, flexDirection: "row", alignItems: "center", gap: 6 },
  pill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: R,
    backgroundColor: "#f3f0e9",
  },
  pillDefault: { backgroundColor: "#f6e9c4" },
  pillText: { fontSize: 11, fontWeight: "700", color: UI.muted },
  addrText: { fontSize: 13.5, lineHeight: 20, color: UI.body },
  phoneRow: { marginTop: 8, flexDirection: "row", alignItems: "center", gap: 6 },
  phoneText: { flexShrink: 1, fontSize: 12.5, fontWeight: "600", color: UI.muted },
  check: {
    width: 22,
    height: 22,
    borderRadius: R,
    borderWidth: 1.5,
    borderColor: "#d6d0c2",
    alignItems: "center",
    justifyContent: "center",
  },
  checkOn: { backgroundColor: UI.green, borderColor: UI.green },
  actions: { flexDirection: "row", borderTopWidth: 1, borderTopColor: UI.borderSoft },
  actionBtn: {
    flex: 1,
    height: 44,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
  },
  actionDivider: { borderLeftWidth: 1, borderLeftColor: UI.borderSoft },
  actionText: { fontSize: 13, fontWeight: "700" },
});

const f = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: "rgba(17,17,17,0.65)" },
  frame: { flex: 1, paddingHorizontal: 10 },
  panel: {
    flex: 1,
    backgroundColor: "#fff",
    borderRadius: R,
    borderWidth: 1,
    borderColor: UI.green,
    overflow: "hidden",
  },
  header: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    padding: 14,
    backgroundColor: UI.black,
  },
  headerIcon: {
    width: 40,
    height: 40,
    borderRadius: R,
    borderWidth: 1,
    borderColor: UI.green,
    alignItems: "center",
    justifyContent: "center",
  },
  headerTitle: { fontSize: 17, fontWeight: "800", color: "#fff" },
  headerSub: { marginTop: 2, fontSize: 12.5, color: "#bdb7a8" },
  closeBtn: {
    width: 36,
    height: 36,
    borderRadius: R,
    backgroundColor: "#2a2a2a",
    alignItems: "center",
    justifyContent: "center",
  },
  progressTrack: { height: 4, backgroundColor: UI.greenSoft },
  progressFill: { height: 4, backgroundColor: UI.green },
  scroll: { flex: 1, backgroundColor: UI.bg },
  body: { padding: 12, paddingBottom: 24, gap: 12 },

  locateCard: {
    flexDirection: "row",
    alignItems: "center",
    borderRadius: R,
    borderWidth: 1,
    borderColor: UI.greenLine,
    backgroundColor: UI.greenSoft,
    overflow: "hidden",
  },
  locateIcon: {
    width: 56,
    alignSelf: "stretch",
    backgroundColor: UI.black,
    alignItems: "center",
    justifyContent: "center",
  },
  locateBody: { flex: 1, paddingHorizontal: 12, paddingVertical: 12 },
  locateTitle: { fontSize: 14.5, fontWeight: "800", color: UI.greenDark },
  locateSub: { marginTop: 2, fontSize: 12.5, color: UI.muted },

  section: {
    backgroundColor: "#fff",
    borderRadius: R,
    borderWidth: 1,
    borderColor: UI.border,
  },
  sectionHead: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    padding: 12,
    borderBottomWidth: 1,
    borderBottomColor: UI.borderSoft,
  },
  stepBox: {
    paddingHorizontal: 7,
    paddingVertical: 3,
    borderRadius: R,
    backgroundColor: UI.black,
  },
  stepText: { fontSize: 11, fontWeight: "800", color: UI.green },
  sectionText: {
    fontSize: 13,
    fontWeight: "800",
    color: UI.ink,
    textTransform: "uppercase",
    letterSpacing: 0.8,
  },
  sectionBody: { padding: 12, gap: 14 },

  row2: { flexDirection: "row", gap: 10 },

  labelRow: { flexDirection: "row", alignItems: "center", flexWrap: "wrap", gap: 8, marginBottom: 6 },
  label: { fontSize: 12.5, fontWeight: "700", color: UI.body },
  hint: { fontSize: 11.5, color: UI.faint },

  box: {
    minHeight: 48,
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingHorizontal: 12,
    borderRadius: R,
    borderWidth: 1,
    borderColor: UI.border,
    backgroundColor: UI.field,
  },
  boxMulti: { alignItems: "flex-start", paddingTop: 12, minHeight: 94 },
  boxFocused: { borderColor: UI.green, backgroundColor: "#fff" },
  boxError: { borderColor: UI.red, backgroundColor: "#fffafa" },
  prefixWrap: {
    paddingRight: 10,
    borderRightWidth: 1,
    borderRightColor: UI.border,
    height: 24,
    justifyContent: "center",
  },
  prefixText: { fontSize: 14, fontWeight: "700", color: UI.body },
  input: { flex: 1, paddingVertical: 0, fontSize: 15, color: UI.ink },
  inputMulti: { minHeight: 70 },
  errorRow: { marginTop: 5, flexDirection: "row", alignItems: "center", gap: 4 },
  errorText: { flex: 1, fontSize: 12, color: UI.red },

  typeRow: {
    flexDirection: "row",
    borderRadius: R,
    borderWidth: 1,
    borderColor: UI.border,
    overflow: "hidden",
  },
  typeChip: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    height: 46,
    backgroundColor: UI.field,
  },
  typeDivider: { borderLeftWidth: 1, borderLeftColor: UI.border },
  typeChipActive: { backgroundColor: UI.black },
  typeText: { fontSize: 14, fontWeight: "700", color: UI.body },

  defaultRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    padding: 12,
    borderRadius: R,
    backgroundColor: UI.field,
    borderWidth: 1,
    borderColor: UI.border,
  },
  defaultTitle: { fontSize: 14, fontWeight: "700", color: UI.ink },
  defaultSub: { marginTop: 2, fontSize: 12.5, color: UI.muted },

  errorBanner: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingHorizontal: 14,
    paddingVertical: 8,
    backgroundColor: UI.redSoft,
    borderTopWidth: 1,
    borderTopColor: UI.redLine,
  },
  errorBannerText: { fontSize: 12.5, fontWeight: "700", color: UI.red },

  footer: {
    flexDirection: "row",
    gap: 10,
    padding: 12,
    borderTopWidth: 1,
    borderTopColor: UI.border,
    backgroundColor: "#fff",
  },
  cancelBtn: {
    flex: 1,
    height: 50,
    borderRadius: R,
    borderWidth: 1,
    borderColor: UI.black,
    backgroundColor: "#fff",
    alignItems: "center",
    justifyContent: "center",
  },
  cancelText: { fontSize: 15, fontWeight: "700", color: UI.ink },
  saveBtn: {
    flex: 2,
    height: 50,
    borderRadius: R,
    backgroundColor: UI.black,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
  },
  saveText: { fontSize: 15, fontWeight: "800", color: "#fff" },
});

const p = StyleSheet.create({
  backdrop: {
    flex: 1,
    justifyContent: "center",
    paddingHorizontal: 20,
    paddingVertical: 60,
    backgroundColor: "rgba(17,17,17,0.65)",
  },
  panel: {
    maxHeight: "100%",
    backgroundColor: "#fff",
    borderRadius: R,
    borderWidth: 1,
    borderColor: UI.green,
    overflow: "hidden",
  },
  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 16,
    paddingVertical: 12,
    backgroundColor: UI.black,
  },
  title: { fontSize: 16, fontWeight: "800", color: "#fff" },
  searchWrap: { padding: 12 },
  empty: { padding: 24, textAlign: "center", fontSize: 14, color: UI.muted },
  option: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 16,
    paddingVertical: 14,
    borderBottomWidth: 1,
    borderBottomColor: UI.borderSoft,
  },
  optionActive: { backgroundColor: UI.greenSoft },
  optionText: { fontSize: 15, color: UI.body },
  optionTextActive: { fontWeight: "800", color: UI.greenDark },
});