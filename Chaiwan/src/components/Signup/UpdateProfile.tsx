import React, { useEffect, useMemo, useState } from "react";
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  Image,
  StyleSheet,
  ScrollView,
  ActivityIndicator,
  Alert,
  useColorScheme,
} from "react-native";
import { useDispatch, useSelector } from "react-redux";
import { Controller, useForm } from "react-hook-form";
import { yupResolver } from "@hookform/resolvers/yup";
import * as yup from "yup";
import * as ImagePicker from "expo-image-picker";
import { Ionicons } from "@expo/vector-icons";

// Adjust these relative paths to match this file's location
import { fetchUser } from "../../redux/slices/authSlice";
import API from "../../utils/axiosInstance";

// Images server root par serve hoti hain (API URL se /api/v1 hata kar)
const IMAGE_BASE = (process.env.EXPO_PUBLIC_API_URL || "").replace(
  /\/api\/v1\/?$/,
  ""
);

/* =========================================================
   THEME (Chai-Wan logo: white + black + gold, light + dark)
========================================================= */

type Palette = {
  gold: string;
  goldDark: string;
  goldSoft: string;
  goldLine: string;
  ink: string;
  text: string;
  muted: string;
  faint: string;
  line: string;
  border: string;
  bg: string;
  card: string;
  field: string;
  readOnly: string;
  rose: string;
  roseSoft: string;
  amber: string;
  amberSoft: string;
  hero: string;
  primary: string;
  onPrimary: string;
  primaryIcon: string;
};

const lightTheme: Palette = {
  gold: "#c2912a",
  goldDark: "#9a7019",
  goldSoft: "#fbf4e3",
  goldLine: "#ecd9a8",
  ink: "#16140f",
  text: "#403c33",
  muted: "#756f62",
  faint: "#a39c8c",
  line: "#eeebe1",
  border: "#e2ddcf",
  bg: "#f4f2ec",
  card: "#ffffff",
  field: "#fbfaf6",
  readOnly: "#f3f0e9",
  rose: "#d93a3a",
  roseSoft: "#fdeeee",
  amber: "#b45309",
  amberSoft: "#fff6e8",
  hero: "#111111",
  primary: "#111111",
  onPrimary: "#ffffff",
  primaryIcon: "#c2912a",
};

const darkTheme: Palette = {
  gold: "#d4a53c",
  goldDark: "#e6c271",
  goldSoft: "#2a2314",
  goldLine: "#5a4a22",
  ink: "#f5f1e8",
  text: "#d2ccbd",
  muted: "#a39c8c",
  faint: "#756f62",
  line: "#24211b",
  border: "#322e26",
  bg: "#0f0e0c",
  card: "#1a1814",
  field: "#14120f",
  readOnly: "#211f1a",
  rose: "#ef5350",
  roseSoft: "#2e1a1a",
  amber: "#f59e0b",
  amberSoft: "#2e2212",
  hero: "#050505",
  primary: "#d4a53c",
  onPrimary: "#111111",
  primaryIcon: "#111111",
};

// Corner shape: 0 = sharp rectangle
const R = 0;

type AvatarAsset = {
  uri: string;
  name: string;
  type: string;
} | null;

const schema = yup.object({
  name: yup
    .string()
    .trim()
    .min(2, "Name must contain at least 2 characters")
    .max(80, "Name cannot exceed 80 characters")
    .required("Name is required"),

  alternatePhoneNumber: yup
    .string()
    .nullable()
    .test(
      "valid-mobile",
      "Enter a valid 10-digit Indian mobile number",
      (value) => !value || /^[6-9]\d{9}$/.test(value)
    ),
});

type FormValues = {
  name: string;
  alternatePhoneNumber?: string | null;
};

const getInitials = (name?: string) => {
  if (!name) return "U";

  return name
    .trim()
    .split(/\s+/)
    .map((part) => part[0]?.toUpperCase())
    .slice(0, 2)
    .join("");
};

const resolveAvatarUrl = (url?: string) => {
  if (!url) return "";

  if (
    url.startsWith("http://") ||
    url.startsWith("https://") ||
    url.startsWith("data:") ||
    url.startsWith("file:")
  ) {
    return url;
  }

  return `${IMAGE_BASE}${url.startsWith("/") ? "" : "/"}${url}`;
};

// Backend multer: sirf JPG/JPEG/PNG (+PDF), limit 10MB
const ALLOWED_TYPES = ["image/jpeg", "image/jpg", "image/png"];
const MAX_FILE_SIZE = 10 * 1024 * 1024;

type Props = {
  /**
   * Profile se theme pass karo: <UpdateProfile isDark={isDark} />
   * Na do to phone ki system theme follow hogi.
   */
  isDark?: boolean;
};

export default function UpdateProfile({ isDark }: Props) {
  const dispatch = useDispatch<any>();
  const system = useColorScheme();
  const { user: loggedInUser } = useSelector((state: any) => state.auth);

  const dark = isDark ?? system === "dark";
  const C = dark ? darkTheme : lightTheme;
  const styles = useMemo(() => createStyles(C), [C]);

  const [preview, setPreview] = useState("");
  const [pendingAvatar, setPendingAvatar] = useState<AvatarAsset>(null);
  const [loading, setLoading] = useState(false);
  const [focusedField, setFocusedField] = useState<string | null>(null);

  const {
    control,
    handleSubmit,
    reset,
    watch,
    formState: { errors, isDirty },
  } = useForm<FormValues>({
    resolver: yupResolver(schema) as any,
    defaultValues: { name: "", alternatePhoneNumber: "" },
  });

  const watchedName = watch("name");

  useEffect(() => {
    if (!loggedInUser) return;

    reset({
      name: loggedInUser.name || "",
      alternatePhoneNumber: loggedInUser.alternatePhoneNumber || "",
    });
    setPreview(resolveAvatarUrl(loggedInUser.avatar?.url));
    setPendingAvatar(null);
  }, [loggedInUser, reset]);

  const pickAvatar = async () => {
    const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();

    if (!permission.granted) {
      Alert.alert(
        "Permission needed",
        "Allow photo library access to change your profile picture."
      );
      return;
    }

    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ["images"],
      allowsEditing: true,
      aspect: [1, 1],
      quality: 0.9,
    });

    if (result.canceled || !result.assets?.length) return;

    const asset = result.assets[0];
    const mimeType = asset.mimeType || "image/jpeg";
    const fileName = asset.fileName || `avatar-${Date.now()}.jpg`;

    if (!ALLOWED_TYPES.includes(mimeType)) {
      Alert.alert("Unsupported file", "Only JPG or PNG images are allowed.");
      return;
    }

    if (asset.fileSize && asset.fileSize > MAX_FILE_SIZE) {
      Alert.alert("File too large", "Profile image must be smaller than 10 MB.");
      return;
    }

    setPendingAvatar({ uri: asset.uri, name: fileName, type: mimeType });
    setPreview(asset.uri);
  };

  // Backend saved avatar hatane ko support nahi karta, ye sirf
  // UNSAVED selection cancel karta hai.
  const handleRemoveAvatar = () => {
    setPendingAvatar(null);
    setPreview(resolveAvatarUrl(loggedInUser?.avatar?.url));
  };

  const handleCancel = () => {
    if (!loggedInUser) return;

    reset({
      name: loggedInUser.name || "",
      alternatePhoneNumber: loggedInUser.alternatePhoneNumber || "",
    });
    setPreview(resolveAvatarUrl(loggedInUser.avatar?.url));
    setPendingAvatar(null);
  };

  const onSubmit = async (formData: FormValues) => {
    try {
      setLoading(true);

      const payload = new FormData();
      payload.append("name", (formData.name || "").trim());
      payload.append("alternatePhoneNumber", formData.alternatePhoneNumber || "");

      if (pendingAvatar) {
        payload.append("avatar", {
          uri: pendingAvatar.uri,
          name: pendingAvatar.name,
          type: pendingAvatar.type,
        } as any);
      }

      // RN me manual multipart Content-Type header mat lagao,
      // boundary platform khud banata hai.
      await API.put("/me/update", payload);

      await dispatch(fetchUser());

      Alert.alert("Success", "Profile updated successfully");

      setPendingAvatar(null);
      reset({
        name: (formData.name || "").trim(),
        alternatePhoneNumber: formData.alternatePhoneNumber || "",
      });
    } catch (error: any) {
      Alert.alert(
        "Update failed",
        error?.response?.data?.message || "Unable to update your profile"
      );
    } finally {
      setLoading(false);
    }
  };

  // Photo change bhi "dirty" maana jaye (web me setValue se hota tha)
  const hasChanges = isDirty || !!pendingAvatar;
  const canSubmit = !loading && hasChanges;

  const displayName = (watchedName || loggedInUser?.name || "").trim();

  return (
    <ScrollView
      style={styles.screen}
      contentContainerStyle={styles.scrollBody}
      keyboardShouldPersistTaps="handled"
      showsVerticalScrollIndicator={false}
      nestedScrollEnabled
    >
      {/* Profile header */}
      <View style={styles.panel}>
        <View style={styles.hero}>
          <TouchableOpacity
            activeOpacity={0.85}
            onPress={pickAvatar}
            accessibilityLabel="Change profile photo"
          >
            <View style={styles.avatar}>
              {preview ? (
                <Image
                  source={{ uri: preview }}
                  style={styles.avatarImage}
                  onError={() => setPreview("")}
                />
              ) : (
                <Text style={styles.avatarInitials}>{getInitials(displayName)}</Text>
              )}
            </View>
            <View style={styles.cameraBadge}>
              <Ionicons name="camera" size={14} color="#111111" />
            </View>
          </TouchableOpacity>

          <View style={styles.heroInfo}>
            <Text style={styles.heroName} numberOfLines={2}>
              {displayName || "Your name"}
            </Text>
            {!!loggedInUser?.phoneNumber && (
              <View style={styles.row}>
                <Ionicons name="call-outline" size={13} color="#d4a53c" />
                <Text style={styles.heroPhone}>+91 {loggedInUser.phoneNumber}</Text>
              </View>
            )}
          </View>
        </View>

        <View style={styles.photoBar}>
          <View style={{ flex: 1 }}>
            <Text style={styles.photoTitle}>
              {pendingAvatar ? "New photo selected" : "Profile photo"}
            </Text>
            <Text style={styles.photoHint}>
              {pendingAvatar ? "Save changes to apply it" : "JPG or PNG · Max 10 MB"}
            </Text>
          </View>

          <TouchableOpacity
            style={styles.photoBtn}
            onPress={pendingAvatar ? handleRemoveAvatar : pickAvatar}
            disabled={loading}
            activeOpacity={0.8}
          >
            <Ionicons
              name={pendingAvatar ? "close" : "cloud-upload-outline"}
              size={16}
              color={C.goldDark}
            />
            <Text style={styles.photoBtnText}>{pendingAvatar ? "Undo" : "Upload"}</Text>
          </TouchableOpacity>
        </View>
      </View>

      {/* Personal information */}
      <View style={styles.panel}>
        <View style={styles.panelHead}>
          <View style={styles.headIcon}>
            <Ionicons name="person-outline" size={15} color="#d4a53c" />
          </View>
          <Text style={styles.panelTitle}>Personal information</Text>
        </View>

        <View style={styles.fields}>
          {/* Full name */}
          <Controller
            control={control}
            name="name"
            render={({ field: { onChange, onBlur, value } }) => (
              <Field styles={styles} c={C} label="Full name" required error={errors.name?.message}>
                <View
                  style={[
                    styles.inputBox,
                    focusedField === "name" && styles.inputFocused,
                    !!errors.name && styles.inputError,
                  ]}
                >
                  <Ionicons
                    name="person-outline"
                    size={18}
                    color={focusedField === "name" ? C.gold : C.faint}
                  />
                  <TextInput
                    value={value}
                    onChangeText={onChange}
                    onFocus={() => setFocusedField("name")}
                    onBlur={() => {
                      setFocusedField(null);
                      onBlur();
                    }}
                    placeholder="Enter your full name"
                    placeholderTextColor={C.faint}
                    selectionColor={C.gold}
                    keyboardAppearance={dark ? "dark" : "light"}
                    autoComplete="name"
                    style={styles.inputText}
                  />
                </View>
              </Field>
            )}
          />

          {/* Alternate mobile number */}
          <Controller
            control={control}
            name="alternatePhoneNumber"
            render={({ field: { onChange, onBlur, value } }) => (
              <Field
                styles={styles}
                c={C}
                label="Alternate mobile number"
                optional
                hint="Your sign-in number stays unchanged."
                error={errors.alternatePhoneNumber?.message}
              >
                <View
                  style={[
                    styles.inputBox,
                    focusedField === "alt" && styles.inputFocused,
                    !!errors.alternatePhoneNumber && styles.inputError,
                  ]}
                >
                  <Text style={styles.prefix}>+91</Text>
                  <TextInput
                    value={value || ""}
                    onChangeText={(text) =>
                      onChange(text.replace(/\D/g, "").slice(0, 10))
                    }
                    onFocus={() => setFocusedField("alt")}
                    onBlur={() => {
                      setFocusedField(null);
                      onBlur();
                    }}
                    placeholder="10-digit mobile number"
                    placeholderTextColor={C.faint}
                    selectionColor={C.gold}
                    keyboardAppearance={dark ? "dark" : "light"}
                    keyboardType="number-pad"
                    maxLength={10}
                    autoComplete="tel-national"
                    style={styles.inputText}
                  />
                </View>
              </Field>
            )}
          />
        </View>
      </View>

      {/* Sign-in details (read-only) */}
      <View style={styles.panel}>
        <View style={styles.panelHead}>
          <View style={styles.headIcon}>
            <Ionicons name="lock-closed-outline" size={15} color="#d4a53c" />
          </View>
          <Text style={styles.panelTitle}>Sign-in details</Text>
          <Text style={styles.panelMeta}>Locked</Text>
        </View>

        <View style={styles.fields}>
          <Field
            styles={styles}
            c={C}
            label="Sign-in mobile number"
            hint="Used for OTP login and cannot be changed here."
          >
            <View style={[styles.inputBox, styles.readOnlyBox]}>
              <Text style={styles.prefix}>+91</Text>
              <Text style={styles.readOnlyText} numberOfLines={1}>
                {loggedInUser?.phoneNumber || "No sign-in number"}
              </Text>
              <Ionicons name="lock-closed" size={14} color={C.faint} />
            </View>
          </Field>

          <Field styles={styles} c={C} label="Email address" hint="Contact support to change your email.">
            <View style={[styles.inputBox, styles.readOnlyBox]}>
              <Ionicons name="mail-outline" size={18} color={C.faint} />
              <Text style={styles.readOnlyText} numberOfLines={1}>
                {loggedInUser?.email || "No email added"}
              </Text>
              <Ionicons name="lock-closed" size={14} color={C.faint} />
            </View>
          </Field>
        </View>
      </View>

      {hasChanges && !loading && (
        <View style={styles.unsavedBanner}>
          <Ionicons name="information-circle" size={18} color={C.amber} />
          <Text style={styles.unsavedText}>You have unsaved changes</Text>
        </View>
      )}

      <View style={styles.actionsRow}>
        <TouchableOpacity
          style={[styles.cancelButton, (loading || !hasChanges) && { opacity: 0.5 }]}
          onPress={handleCancel}
          disabled={loading || !hasChanges}
          activeOpacity={0.8}
        >
          <Text style={styles.cancelButtonText}>Cancel</Text>
        </TouchableOpacity>

        <TouchableOpacity
          style={[styles.submitButton, !canSubmit && !loading && styles.submitButtonDisabled]}
          onPress={handleSubmit(onSubmit)}
          disabled={!canSubmit}
          activeOpacity={0.85}
        >
          {loading ? (
            <ActivityIndicator size="small" color={C.primaryIcon} />
          ) : (
            <Ionicons name="checkmark" size={18} color={canSubmit ? C.primaryIcon : C.faint} />
          )}
          <Text style={[styles.submitButtonText, !canSubmit && !loading && { color: C.faint }]}>
            {loading ? "Saving..." : "Save changes"}
          </Text>
        </TouchableOpacity>
      </View>
    </ScrollView>
  );
}

const Field = ({
  styles,
  c,
  label,
  required = false,
  optional = false,
  hint,
  error,
  children,
}: {
  styles: ReturnType<typeof createStyles>;
  c: Palette;
  label: string;
  required?: boolean;
  optional?: boolean;
  hint?: string;
  error?: string;
  children: React.ReactNode;
}) => (
  <View>
    <Text style={styles.fieldLabel}>
      {label}
      {required && <Text style={styles.requiredMark}> *</Text>}
      {optional && <Text style={styles.optionalMark}>  (optional)</Text>}
    </Text>

    {children}

    {error ? (
      <View style={styles.errorRow}>
        <Ionicons name="alert-circle" size={14} color={c.rose} />
        <Text style={styles.errorText}>{error}</Text>
      </View>
    ) : hint ? (
      <Text style={styles.fieldHint}>{hint}</Text>
    ) : null}
  </View>
);

const createStyles = (C: Palette) =>
  StyleSheet.create({
    screen: { flex: 1, width: "100%", backgroundColor: C.bg },
    scrollBody: {
      flexGrow: 1,
      padding: 12,
      paddingBottom: 40,
      width: "100%",
      maxWidth: 620,
      alignSelf: "center",
      gap: 12,
    },
    row: { marginTop: 6, flexDirection: "row", alignItems: "center", gap: 6 },

    panel: {
      backgroundColor: C.card,
      borderRadius: R,
      borderWidth: 1,
      borderColor: C.border,
    },

    /* hero */
    hero: {
      flexDirection: "row",
      alignItems: "center",
      gap: 16,
      padding: 16,
      backgroundColor: C.hero,
      borderBottomWidth: 3,
      borderBottomColor: C.gold,
    },
    avatar: {
      width: 84,
      height: 84,
      borderRadius: R,
      borderWidth: 2,
      borderColor: C.gold,
      backgroundColor: "#ffffff",
      alignItems: "center",
      justifyContent: "center",
      overflow: "hidden",
    },
    avatarImage: { width: "100%", height: "100%" },
    avatarInitials: { color: "#9a7019", fontSize: 28, fontWeight: "800" },
    cameraBadge: {
      position: "absolute",
      right: 0,
      bottom: 0,
      width: 28,
      height: 28,
      borderRadius: R,
      backgroundColor: "#d4a53c",
      alignItems: "center",
      justifyContent: "center",
    },
    heroInfo: { flex: 1, minWidth: 0 },
    heroName: { fontSize: 20, fontWeight: "800", color: "#ffffff" },
    heroPhone: { fontSize: 13, fontWeight: "600", color: "#cfc9ba" },

    photoBar: { flexDirection: "row", alignItems: "center", gap: 12, padding: 12 },
    photoTitle: { fontSize: 14, fontWeight: "800", color: C.ink },
    photoHint: { marginTop: 2, fontSize: 11.5, color: C.muted },
    photoBtn: {
      height: 40,
      minWidth: 100,
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "center",
      gap: 6,
      paddingHorizontal: 14,
      borderRadius: R,
      borderWidth: 1,
      borderColor: C.gold,
      backgroundColor: C.goldSoft,
    },
    photoBtnText: { fontSize: 13, fontWeight: "800", color: C.goldDark },

    /* sections */
    panelHead: {
      flexDirection: "row",
      alignItems: "center",
      gap: 10,
      padding: 12,
      borderBottomWidth: 1,
      borderBottomColor: C.line,
    },
    headIcon: {
      width: 26,
      height: 26,
      borderRadius: R,
      backgroundColor: "#111111",
      alignItems: "center",
      justifyContent: "center",
    },
    panelTitle: {
      flex: 1,
      fontSize: 13,
      fontWeight: "800",
      color: C.ink,
      textTransform: "uppercase",
      letterSpacing: 0.8,
    },
    panelMeta: { fontSize: 12, fontWeight: "600", color: C.muted },
    fields: { padding: 12, gap: 16 },

    fieldLabel: { marginBottom: 6, fontSize: 12.5, fontWeight: "700", color: C.text },
    requiredMark: { color: C.rose },
    optionalMark: { fontWeight: "500", color: C.faint },
    fieldHint: { marginTop: 6, fontSize: 11.5, lineHeight: 16, color: C.muted },

    inputBox: {
      height: 50,
      flexDirection: "row",
      alignItems: "center",
      gap: 10,
      borderRadius: R,
      borderWidth: 1,
      borderColor: C.border,
      backgroundColor: C.field,
      paddingHorizontal: 12,
    },
    inputFocused: { borderColor: C.gold, backgroundColor: C.card },
    inputError: { borderColor: C.rose, backgroundColor: C.roseSoft },
    inputText: { flex: 1, height: "100%", padding: 0, fontSize: 15, color: C.ink },
    prefix: {
      fontSize: 14,
      fontWeight: "700",
      color: C.text,
      lineHeight: 22,
      paddingRight: 10,
      borderRightWidth: 1,
      borderRightColor: C.border,
    },
    readOnlyBox: { backgroundColor: C.readOnly },
    readOnlyText: { flex: 1, fontSize: 15, color: C.muted },
    errorRow: { marginTop: 6, flexDirection: "row", alignItems: "center", gap: 5 },
    errorText: { flex: 1, fontSize: 12, lineHeight: 16, color: C.rose },

    unsavedBanner: {
      flexDirection: "row",
      alignItems: "center",
      gap: 8,
      borderRadius: R,
      borderLeftWidth: 4,
      borderLeftColor: C.amber,
      backgroundColor: C.amberSoft,
      padding: 12,
    },
    unsavedText: { fontSize: 12.5, fontWeight: "700", color: C.amber },

    actionsRow: { flexDirection: "row", gap: 10 },
    cancelButton: {
      flex: 1,
      minHeight: 50,
      borderRadius: R,
      borderWidth: 1,
      borderColor: C.ink,
      backgroundColor: C.card,
      alignItems: "center",
      justifyContent: "center",
    },
    cancelButtonText: { fontSize: 14, fontWeight: "800", color: C.ink },
    submitButton: {
      flex: 1.6,
      minHeight: 50,
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "center",
      gap: 8,
      borderRadius: R,
      backgroundColor: C.primary,
    },
    submitButtonDisabled: { backgroundColor: C.border },
    submitButtonText: { fontSize: 14, fontWeight: "800", color: C.onPrimary },
  });