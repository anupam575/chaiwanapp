import React, { useMemo, useState } from "react";
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  StyleSheet,
  ScrollView,
  Alert,
} from "react-native";
import { useRouter } from "expo-router";
import { Ionicons } from "@expo/vector-icons";

// Adjust this relative path to match where your utils/axiosInstance
// actually lives relative to this file's final location
import API from "../../utils/axiosInstance";

type Errors = {
  oldPassword?: string;
  newPassword?: string;
  confirmPassword?: string;
};

const getPasswordStrength = (password: string) => {
  if (!password) {
    return { score: 0, label: "Not set", message: "Use at least 8 characters." };
  }

  let score = 0;

  if (password.length >= 8) score += 1;
  if (/[A-Z]/.test(password)) score += 1;
  if (/[a-z]/.test(password)) score += 1;
  if (/\d/.test(password)) score += 1;
  if (/[^A-Za-z0-9]/.test(password)) score += 1;

  if (score <= 2) {
    return { score, label: "Weak", message: "Add uppercase, numbers and symbols." };
  }

  if (score <= 4) {
    return { score, label: "Good", message: "Your password is reasonably secure." };
  }

  return {
    score,
    label: "Strong",
    message: "Your password meets all recommended checks.",
  };
};

export default function UpdatePassword() {
  const router = useRouter();

  const [oldPassword, setOldPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");

  const [showOld, setShowOld] = useState(false);
  const [showNew, setShowNew] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);

  const [loading, setLoading] = useState(false);
  const [errors, setErrors] = useState<Errors>({});

  const strength = useMemo(() => getPasswordStrength(newPassword), [newPassword]);

  const validate = () => {
    const nextErrors: Errors = {};

    if (!oldPassword) {
      nextErrors.oldPassword = "Enter your current password";
    }

    if (!newPassword) {
      nextErrors.newPassword = "Enter a new password";
    } else if (newPassword.length < 8) {
      nextErrors.newPassword = "Password must be at least 8 characters";
    } else if (!/[A-Z]/.test(newPassword)) {
      nextErrors.newPassword = "Add at least one uppercase letter";
    } else if (!/[a-z]/.test(newPassword)) {
      nextErrors.newPassword = "Add at least one lowercase letter";
    } else if (!/\d/.test(newPassword)) {
      nextErrors.newPassword = "Add at least one number";
    } else if (!/[^A-Za-z0-9]/.test(newPassword)) {
      nextErrors.newPassword = "Add at least one special character";
    } else if (newPassword === oldPassword) {
      nextErrors.newPassword =
        "New password must be different from the current password";
    }

    if (!confirmPassword) {
      nextErrors.confirmPassword = "Confirm your new password";
    } else if (newPassword !== confirmPassword) {
      nextErrors.confirmPassword = "Passwords do not match";
    }

    setErrors(nextErrors);
    return Object.keys(nextErrors).length === 0;
  };

  const handleChange = (
    field: "oldPassword" | "newPassword" | "confirmPassword",
    value: string
  ) => {
    if (field === "oldPassword") setOldPassword(value);
    if (field === "newPassword") setNewPassword(value);
    if (field === "confirmPassword") setConfirmPassword(value);

    if (errors[field]) {
      setErrors((current) => ({ ...current, [field]: undefined }));
    }
  };

  const handleUpdate = async () => {
    if (!validate()) {
      Alert.alert("Please review the highlighted fields.");
      return;
    }

    try {
      setLoading(true);

      await API.put(
        "/password/update",
        { oldPassword, newPassword, confirmPassword },
        { withCredentials: true }
      );

      Alert.alert("Success", "Password updated successfully");

      setOldPassword("");
      setNewPassword("");
      setConfirmPassword("");
      setErrors({});

      router.push("/auth/login");
    } catch (error: any) {
      Alert.alert(
        "Update failed",
        error?.response?.data?.message || "Unable to update password"
      );
    } finally {
      setLoading(false);
    }
  };

  const handleCancel = () => {
    setOldPassword("");
    setNewPassword("");
    setConfirmPassword("");
    setErrors({});
  };

  const passwordFields = [
    {
      name: "oldPassword" as const,
      label: "Current password",
      value: oldPassword,
      show: showOld,
      toggle: () => setShowOld((current) => !current),
      placeholder: "Enter current password",
      autoComplete: "current-password" as const,
      error: errors.oldPassword,
    },
    {
      name: "newPassword" as const,
      label: "New password",
      value: newPassword,
      show: showNew,
      toggle: () => setShowNew((current) => !current),
      placeholder: "Create a new password",
      autoComplete: "password-new" as const,
      error: errors.newPassword,
    },
    {
      name: "confirmPassword" as const,
      label: "Confirm new password",
      value: confirmPassword,
      show: showConfirm,
      toggle: () => setShowConfirm((current) => !current),
      placeholder: "Re-enter new password",
      autoComplete: "password-new" as const,
      error: errors.confirmPassword,
    },
  ];

  const canSubmit = !loading && oldPassword && newPassword && confirmPassword;

  return (
    <ScrollView style={styles.screen} contentContainerStyle={styles.scrollBody} nestedScrollEnabled>
      {/* Security info panel */}
      <View style={styles.infoPanel}>
        <View style={styles.lockIconWrap}>
          <Ionicons name="lock-closed-outline" size={26} color="#168044" />
        </View>

        <Text style={styles.infoTitle}>Password security</Text>
        <Text style={styles.infoBody}>
          Use a strong and unique password that you do not use on other
          websites.
        </Text>

        <View style={{ marginTop: 16, gap: 10 }}>
          <Requirement valid={newPassword.length >= 8} label="At least 8 characters" />
          <Requirement valid={/[A-Z]/.test(newPassword)} label="One uppercase letter" />
          <Requirement valid={/[a-z]/.test(newPassword)} label="One lowercase letter" />
          <Requirement valid={/\d/.test(newPassword)} label="One number" />
          <Requirement
            valid={/[^A-Za-z0-9]/.test(newPassword)}
            label="One special character"
          />
        </View>

        <View style={styles.tipBox}>
          <Text style={styles.tipTitle}>Security tip</Text>
          <Text style={styles.tipBody}>
            Never share your password or verification code with anyone.
          </Text>
        </View>
      </View>

      {/* Password form */}
      <View style={styles.formSection}>
        <View style={styles.formHeader}>
          <Text style={styles.formTitle}>Change password</Text>
          <Text style={styles.formSubtitle}>
            Enter your current password and choose a secure new password.
          </Text>
        </View>

        <View style={{ marginTop: 18, gap: 18 }}>
          {passwordFields.map((field) => (
            <Field key={field.name} label={field.label} required error={field.error}>
              <View style={{ position: "relative", justifyContent: "center" }}>
                <TextInput
                  value={field.value}
                  onChangeText={(text) => handleChange(field.name, text)}
                  placeholder={field.placeholder}
                  placeholderTextColor="#7a7363"
                  secureTextEntry={!field.show}
                  autoComplete={field.autoComplete}
                  style={[inputStyle(Boolean(field.error)), { paddingRight: 44 }]}
                />

                <TouchableOpacity
                  onPress={field.toggle}
                  style={styles.eyeButton}
                  accessibilityLabel={
                    field.show
                      ? `Hide ${field.label.toLowerCase()}`
                      : `Show ${field.label.toLowerCase()}`
                  }
                >
                  <Ionicons
                    name={field.show ? "eye-off-outline" : "eye-outline"}
                    size={20}
                    color="#718077"
                  />
                </TouchableOpacity>
              </View>
            </Field>
          ))}

          {Boolean(newPassword) && (
            <View style={styles.strengthBox}>
              <View style={styles.strengthHeader}>
                <Text style={styles.strengthLabel}>Password strength</Text>

                <View
                  style={[
                    styles.strengthBadge,
                    strength.label === "Strong"
                      ? styles.strengthBadgeStrong
                      : strength.label === "Good"
                      ? styles.strengthBadgeGood
                      : styles.strengthBadgeWeak,
                  ]}
                >
                  <Text
                    style={[
                      styles.strengthBadgeText,
                      strength.label === "Strong"
                        ? styles.strengthBadgeTextStrong
                        : styles.strengthBadgeTextWeak,
                    ]}
                  >
                    {strength.label}
                  </Text>
                </View>
              </View>

              <View style={styles.strengthBars}>
                {[1, 2, 3, 4, 5].map((level) => (
                  <View
                    key={level}
                    style={[
                      styles.strengthBar,
                      level <= strength.score
                        ? strength.label === "Strong"
                          ? styles.strengthBarStrong
                          : strength.label === "Good"
                          ? styles.strengthBarGood
                          : styles.strengthBarWeak
                        : styles.strengthBarEmpty,
                    ]}
                  />
                ))}
              </View>

              <Text style={styles.strengthMessage}>{strength.message}</Text>
            </View>
          )}

          <View style={styles.secureNotice}>
            <View style={styles.secureCheckWrap}>
              <Text style={styles.secureCheckMark}>✓</Text>
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.secureTitle}>Secure password update</Text>
              <Text style={styles.secureBody}>
                Your password is transmitted through an encrypted connection
                and is never displayed after saving.
              </Text>
            </View>
          </View>
        </View>

        <View style={styles.actionsRow}>
          <TouchableOpacity
            style={[styles.cancelButton, loading && { opacity: 0.5 }]}
            onPress={handleCancel}
            disabled={loading}
          >
            <Text style={styles.cancelButtonText}>Cancel</Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={[styles.submitButton, !canSubmit && { opacity: 0.5 }]}
            onPress={handleUpdate}
            disabled={!canSubmit}
          >
            <Text style={styles.submitButtonText}>
              {loading ? "Updating password..." : "Update password"}
            </Text>
          </TouchableOpacity>
        </View>
      </View>
    </ScrollView>
  );
}

const Field = ({
  label,
  required = false,
  error,
  children,
}: {
  label: string;
  required?: boolean;
  error?: string;
  children: React.ReactNode;
}) => (
  <View>
    <Text style={styles.fieldLabel}>
      {label}
      {required && <Text style={styles.requiredMark}> *</Text>}
    </Text>

    {children}

    {error && <Text style={styles.errorText}>⚠ {error}</Text>}
  </View>
);

const Requirement = ({ valid, label }: { valid: boolean; label: string }) => (
  <View style={styles.requirementRow}>
    <View style={[styles.requirementDot, valid && styles.requirementDotValid]}>
      <Text
        style={[
          styles.requirementDotText,
          valid && styles.requirementDotTextValid,
        ]}
      >
        {valid ? "✓" : "•"}
      </Text>
    </View>
    <Text style={[styles.requirementLabel, valid && styles.requirementLabelValid]}>
      {label}
    </Text>
  </View>
);

const inputStyle = (hasError: boolean) => [
  styles.input,
  hasError ? styles.inputError : styles.inputNormal,
];

const styles = StyleSheet.create({
  screen: { flex: 1, width: "100%", backgroundColor: "#f4f5f7" },
  scrollBody: { flexGrow: 1, paddingHorizontal: 16, paddingTop: 20, paddingBottom: 40, width: "100%", maxWidth: 620, alignSelf: "center" },
  infoPanel: { borderRadius: 22, borderWidth: 1, borderColor: "#eceef0", backgroundColor: "#fff", padding: 20, shadowColor: "#182218", shadowOffset: { width: 0, height: 5 }, shadowOpacity: 0.05, shadowRadius: 14, elevation: 2 },
  lockIconWrap: { width: 52, height: 52, borderRadius: 16, backgroundColor: "#eaf5e7", alignItems: "center", justifyContent: "center" },
  infoTitle: { marginTop: 16, fontSize: 17, fontWeight: "800", color: "#252525" },
  infoBody: { marginTop: 6, fontSize: 13, lineHeight: 19, color: "#6f747b" },
  requirementRow: { flexDirection: "row", alignItems: "center", gap: 9 },
  requirementDot: { width: 21, height: 21, borderRadius: 11, alignItems: "center", justifyContent: "center", backgroundColor: "#eef2ec" },
  requirementDotValid: { backgroundColor: "#e6f3e3" },
  requirementDotText: { fontSize: 11, fontWeight: "700", color: "#839087" },
  requirementDotTextValid: { color: "#278516" },
  requirementLabel: { fontSize: 12, color: "#6f747b" },
  requirementLabelValid: { color: "#278516" },
  tipBox: { marginTop: 18, borderRadius: 14, borderWidth: 1, borderColor: "#e7ece6", backgroundColor: "#f8faf7", padding: 13 },
  tipTitle: { fontSize: 10, fontWeight: "800", color: "#278516", textTransform: "uppercase", letterSpacing: 0.8 },
  tipBody: { marginTop: 5, fontSize: 12, lineHeight: 18, color: "#6f747b" },
  formSection: { marginTop: 16, borderRadius: 22, borderWidth: 1, borderColor: "#eceef0", backgroundColor: "#fff", padding: 20, shadowColor: "#182218", shadowOffset: { width: 0, height: 5 }, shadowOpacity: 0.05, shadowRadius: 14, elevation: 2 },
  formHeader: { borderBottomWidth: 1, borderBottomColor: "#eef1ed", paddingBottom: 15 },
  formTitle: { fontSize: 20, fontWeight: "800", color: "#252525" },
  formSubtitle: { marginTop: 5, fontSize: 13, lineHeight: 19, color: "#6f747b" },
  fieldLabel: { fontSize: 12, fontWeight: "700", color: "#3c4145", marginBottom: 7 },
  requiredMark: { color: "#d94b4b" },
  input: { height: 50, borderRadius: 12, borderWidth: 1, paddingHorizontal: 14, fontSize: 14, color: "#252525", backgroundColor: "#fff" },
  inputNormal: { borderColor: "#dfe2e5" },
  inputError: { borderColor: "#d94b4b", backgroundColor: "#fffafa" },
  eyeButton: { position: "absolute", right: 7, height: 36, width: 36, borderRadius: 12, alignItems: "center", justifyContent: "center" },
  errorText: { marginTop: 5, fontSize: 11, lineHeight: 16, color: "#c83d3d" },
  strengthBox: { borderRadius: 14, borderWidth: 1, borderColor: "#e5e9e5", backgroundColor: "#f8faf7", padding: 14 },
  strengthHeader: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 },
  strengthLabel: { fontSize: 11, fontWeight: "800", color: "#718077" },
  strengthBadge: { borderRadius: 999, paddingHorizontal: 10, paddingVertical: 5 },
  strengthBadgeStrong: { backgroundColor: "#e6f3e3" },
  strengthBadgeGood: { backgroundColor: "#fff3d7" },
  strengthBadgeWeak: { backgroundColor: "#fde9e8" },
  strengthBadgeText: { fontSize: 11, fontWeight: "800" },
  strengthBadgeTextStrong: { color: "#278516" },
  strengthBadgeTextWeak: { color: "#c63f3f" },
  strengthBars: { marginTop: 10, flexDirection: "row", gap: 5 },
  strengthBar: { flex: 1, height: 6, borderRadius: 999 },
  strengthBarStrong: { backgroundColor: "#278516" },
  strengthBarGood: { backgroundColor: "#edc638" },
  strengthBarWeak: { backgroundColor: "#d74d4d" },
  strengthBarEmpty: { backgroundColor: "#e5ebe4" },
  strengthMessage: { marginTop: 8, fontSize: 12, lineHeight: 17, color: "#718077" },
  secureNotice: { flexDirection: "row", alignItems: "flex-start", gap: 10, borderRadius: 14, borderWidth: 1, borderColor: "#e5e9e5", backgroundColor: "#f8faf7", padding: 14 },
  secureCheckWrap: { width: 23, height: 23, borderRadius: 12, backgroundColor: "#e6f3e3", alignItems: "center", justifyContent: "center", marginTop: 2 },
  secureCheckMark: { fontSize: 11, fontWeight: "800", color: "#278516" },
  secureTitle: { fontSize: 13, fontWeight: "800", color: "#252525" },
  secureBody: { marginTop: 4, fontSize: 12, lineHeight: 18, color: "#6f747b" },
  actionsRow: { marginTop: 22, borderTopWidth: 1, borderTopColor: "#eef1ed", paddingTop: 18, flexDirection: "row", gap: 10 },
  cancelButton: { flex: 1, minHeight: 48, borderRadius: 14, borderWidth: 1, borderColor: "#dfe2e5", backgroundColor: "#fff", paddingHorizontal: 14, paddingVertical: 12, alignItems: "center", justifyContent: "center" },
  cancelButtonText: { fontSize: 13, color: "#4b5358", fontWeight: "700" },
  submitButton: { flex: 1, minHeight: 48, borderRadius: 14, backgroundColor: "#278516", paddingHorizontal: 14, paddingVertical: 12, alignItems: "center", justifyContent: "center" },
  submitButtonText: { fontSize: 13, fontWeight: "800", color: "#fff", textAlign: "center" },
});
