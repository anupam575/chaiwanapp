import React, { useEffect, useRef, useState } from "react";
import {
  View, Text, TextInput, TouchableOpacity, Pressable, ActivityIndicator, Image, Animated,
  StyleSheet, KeyboardAvoidingView, Platform, ScrollView, Keyboard, StatusBar,
} from "react-native";
import { useRouter } from "expo-router";
import { useDispatch } from "react-redux";
import { Ionicons } from "@expo/vector-icons";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import API, { tokenStorage } from "../../utils/axiosInstance";
import { fetchUser } from "@/redux/slices/authSlice";

type Step = "phone" | "otp";
type Kind = "error" | "success" | "info";

/* Login ke baad yahin jayega. "/" project me match nahi ho raha tha (Unmatched Route),
   isliye shop tab ka path use kiya hai. Group names (app)/(tabs) URL me nahi aate. */
const HOME_ROUTE = "/shop";

/* =========================================================
   BRAND COLORS (logo ke hisaab se: Navy + Gold + White)
========================================================= */
const NAVY = "#0f2547";
const NAVY_SOFT = "#f3f6fb";
const NAVY_LINE = "#d6dfee";
const GOLD = "#b8923a";
const GOLD_DARK = "#8a6a1f";
const GOLD_SOFT = "#faf4e3";
const GOLD_LINE = "#e8d9ae";
const CREAM = "#f7f4ec";
const INK = "#14213d";
const MUTED = "#667085";
const FAINT = "#98a2b3";
const BORDER = "#e3e6ec";
const RED = "#c83d3d";

/* =========================================================
   COMPANY API
========================================================= */
const API_URL = (process.env.EXPO_PUBLIC_API_URL ?? "").replace(/\/+$/, "");
const IMAGE_BASE = API_URL.replace(/\/api\/v1$/, "");
const COMPANY_ENDPOINT = "/company/company-settings";

interface CompanyInfo {
  name?: string;
  tagline?: string;
  logo?: string | null;
}

const resolveImageUrl = (raw?: string | null) => {
  if (typeof raw !== "string" || !raw.trim()) return "";
  if (/^https?:\/\//i.test(raw)) return raw;
  return `${IMAGE_BASE}${raw.startsWith("/") ? "" : "/"}${raw}`;
};

let companyCache: CompanyInfo | null = null;
let companyPromise: Promise<CompanyInfo | null> | null = null;

const loadCompany = (): Promise<CompanyInfo | null> => {
  if (companyCache) return Promise.resolve(companyCache);

  if (!companyPromise) {
    companyPromise = fetch(`${API_URL}${COMPANY_ENDPOINT}`)
      .then((res) => res.json())
      .then((json) => {
        if (json?.success && json?.company) {
          companyCache = json.company as CompanyInfo;
        }
        return companyCache;
      })
      .catch(() => null)
      .finally(() => {
        companyPromise = null;
      });
  }

  return companyPromise;
};

function useCompany() {
  const [company, setCompany] = useState<CompanyInfo | null>(companyCache);

  useEffect(() => {
    if (companyCache) return;
    let alive = true;
    loadCompany().then((data) => {
      if (alive && data) setCompany(data);
    });
    return () => {
      alive = false;
    };
  }, []);

  return company;
}

/* =========================================================
   HERO LOGO
========================================================= */
function HeroLogo({
  logoUrl,
  name,
  compact,
}: {
  logoUrl: string;
  name: string;
  compact: boolean;
}) {
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [logoUrl]);

  const showImage = !!logoUrl && !failed;

  if (showImage) {
    return (
      <Image
        source={{ uri: logoUrl }}
        onError={() => setFailed(true)}
        resizeMode="contain"
        accessibilityLabel={name ? `${name} logo` : "Company logo"}
        style={compact ? styles.logoSmall : styles.logo}
      />
    );
  }

  return (
    <View style={[styles.logoFallback, compact && styles.logoFallbackSmall]}>
      <Ionicons name="leaf" size={compact ? 20 : 28} color={GOLD} />
    </View>
  );
}

const MAX_RESENDS = 3;
const formatPhone = (d: string) => (d.length > 5 ? `${d.slice(0, 5)} ${d.slice(5)}` : d);

const BENEFITS: { icon: React.ComponentProps<typeof Ionicons>["name"]; title: string; text: string }[] = [
  { icon: "shield-checkmark-outline", title: "Secure login", text: "One-time code" },
  { icon: "key-outline", title: "No password", text: "Nothing to remember" },
  { icon: "flash-outline", title: "Quick checkout", text: "Ready in seconds" },
];

export default function OtpAuth() {
  const router = useRouter();
  const dispatch = useDispatch<any>();
  const insets = useSafeAreaInsets();

  const company = useCompany();
  const logoUrl = resolveImageUrl(company?.logo);
  const companyName = company?.name?.trim() || "";

  const [step, setStep] = useState<Step>("phone");
  const [mobile, setMobile] = useState("");
  const [otp, setOtp] = useState("");
  const [accepted, setAccepted] = useState(false);
  const [message, setMessage] = useState("");
  const [statusKind, setStatusKind] = useState<Kind>("error");
  const [testOtp, setTestOtp] = useState("");
  const [loading, setLoading] = useState(false);
  const [cooldown, setCooldown] = useState(0);
  const [resends, setResends] = useState(0);
  const [otpError, setOtpError] = useState(false);
  const [termsError, setTermsError] = useState(false);
  const shake = useRef(new Animated.Value(0)).current;

  const [phoneFocused, setPhoneFocused] = useState(false);
  const [otpFocused, setOtpFocused] = useState(false);
  const [keyboardOpen, setKeyboardOpen] = useState(false);
  const phoneRef = useRef<TextInput>(null);
  const otpRef = useRef<TextInput>(null);

  useEffect(() => {
    const showEvt = Platform.OS === "ios" ? "keyboardWillShow" : "keyboardDidShow";
    const hideEvt = Platform.OS === "ios" ? "keyboardWillHide" : "keyboardDidHide";
    const s = Keyboard.addListener(showEvt, () => setKeyboardOpen(true));
    const h = Keyboard.addListener(hideEvt, () => setKeyboardOpen(false));
    return () => {
      s.remove();
      h.remove();
    };
  }, []);

  useEffect(() => {
    if (cooldown <= 0) return;
    const t = setTimeout(() => setCooldown((c) => c - 1), 1000);
    return () => clearTimeout(t);
  }, [cooldown]);

  // Backend se testOtp aate hi boxes me khud fill ho jata hai aur thodi der baad auto-verify
  useEffect(() => {
    if (step !== "otp" || !testOtp) return;
    setOtp(testOtp);
    setOtpError(false);
    const t = setTimeout(() => verifyOtp(testOtp), 700);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [step, testOtp]);

  const showMessage = (text: string, kind: Kind = "error") => {
    setStatusKind(kind);
    setMessage(text);
  };

  const runShake = () => {
    shake.setValue(0);
    Animated.sequence([
      Animated.timing(shake, { toValue: 10, duration: 60, useNativeDriver: true }),
      Animated.timing(shake, { toValue: -10, duration: 60, useNativeDriver: true }),
      Animated.timing(shake, { toValue: 6, duration: 60, useNativeDriver: true }),
      Animated.timing(shake, { toValue: 0, duration: 60, useNativeDriver: true }),
    ]).start();
  };

  const requestOtp = async () => {
    if (step === "otp" && resends >= MAX_RESENDS) {
      return showMessage("You have reached the resend limit. Please try again later.");
    }
    if (mobile.length !== 10) {
      return showMessage("Please enter a valid 10-digit mobile number.");
    }
    if (!accepted) {
      setTermsError(true);
      return showMessage("Please accept the terms and confirm you are 18 or older.");
    }
    try {
      setLoading(true);
      setMessage("");
      const { data } = await API.post("/auth/otp/request", { mobile });
      // Backend jo testOtp bheje wo production APK me bhi dikhega (__DEV__ check hata diya)
      setTestOtp(data?.testOtp ? String(data.testOtp) : "");
      setOtp("");
      setOtpError(false);
      setResends(step === "otp" ? (r) => r + 1 : 0);
      setStep("otp");
      setCooldown(30);
      // Backend ka message (Development test code...) user ko nahi dikhate
      showMessage("A 6-digit code has been sent to your mobile number.", "success");
    } catch (error: any) {
      showMessage(
        error?.response?.data?.message ||
          "Unable to send a verification code. Please try again."
      );
    } finally {
      setLoading(false);
    }
  };

  const verifyOtp = async (code: string = otp) => {
    if (code.length !== 6) return showMessage("Please enter the 6-digit OTP.");

    try {
      setLoading(true);
      setMessage("");
      const { data } = await API.post("/auth/otp/verify", { mobile, otp: code });

      if (data?.accessToken) {
        await tokenStorage.setTokens(data.accessToken, data.refreshToken);
      }

      const result = await dispatch(fetchUser());
      if (!fetchUser.fulfilled.match(result)) {
        throw new Error(
          (result as any)?.payload || "Unable to load your account information"
        );
      }

      router.replace(HOME_ROUTE as any);
    } catch (error: any) {
      setOtpError(true);
      runShake();
      showMessage(
        error?.response?.data?.message || error?.message || "Unable to verify this code."
      );
    } finally {
      setLoading(false);
    }
  };

  const handleOtpChange = (t: string) => {
    const digits = t.replace(/\D/g, "").slice(0, 6);
    setOtp(digits);
    setMessage("");
    setOtpError(false);
    if (digits.length === 6 && !loading) verifyOtp(digits);
  };

  const goToPhone = () => {
    setStep("phone");
    setOtp("");
    setTestOtp("");
    setMessage("");
    setOtpError(false);
  };

  const phoneValid = mobile.length === 10;
  const canContinue = phoneValid && accepted && !loading;
  const canVerify = otp.length === 6 && !loading;

  const heroTop = insets.top + (keyboardOpen ? 10 : 24);

  return (
    <View style={styles.screen}>
      <StatusBar barStyle="dark-content" backgroundColor="#ffffff" />

      <KeyboardAvoidingView
        style={{ flex: 1 }}
        behavior={Platform.OS === "ios" ? "padding" : "height"}
      >
        <View style={[styles.hero, { paddingTop: heroTop }]}>
          <View style={styles.heroSide}>
            {step === "otp" && (
              <Pressable
                onPress={goToPhone}
                hitSlop={8}
                accessibilityRole="button"
                accessibilityLabel="Change number"
                style={({ pressed }) => [
                  styles.backBtn,
                  pressed && { backgroundColor: GOLD_SOFT, transform: [{ scale: 0.96 }] },
                ]}
              >
                <Ionicons name="chevron-back" size={24} color={NAVY} style={{ marginLeft: -2 }} />
              </Pressable>
            )}
          </View>
          <View style={styles.heroCenter}>
            <HeroLogo logoUrl={logoUrl} name={companyName} compact={keyboardOpen} />
          </View>
          <View style={styles.heroSide} />
        </View>
        <View style={styles.heroLine}>
          <View style={styles.heroLineGold} />
        </View>

        <ScrollView
          style={{ flex: 1, backgroundColor: CREAM }}
          contentContainerStyle={[
            styles.body,
            { paddingBottom: Math.max(insets.bottom, 16) + 20 },
          ]}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="on-drag"
          showsVerticalScrollIndicator={false}
        >
          <View style={styles.card}>
            <View style={styles.stepRow}>
              <View style={[styles.stepBar, styles.stepBarOn]} />
              <View style={[styles.stepBar, step === "otp" && styles.stepBarOn]} />
              <Text style={styles.stepText}>Step {step === "phone" ? 1 : 2} of 2</Text>
            </View>

            {step === "phone" ? (
              <>
                <Text style={styles.title}>Login or sign up</Text>
                <Text style={styles.subtitle}>
                  Enter your mobile number. We will send you a 6-digit code.
                </Text>

                <View style={styles.labelRow}>
                  <Text style={styles.fieldLabel}>Mobile number</Text>
                  {mobile.length > 0 && !phoneValid && (
                    <Text style={styles.counter}>{mobile.length}/10</Text>
                  )}
                </View>
                <Pressable
                  onPress={() => phoneRef.current?.focus()}
                  style={[
                    styles.phoneRow,
                    phoneFocused && styles.inputFocused,
                    phoneValid && !phoneFocused && styles.inputValid,
                  ]}
                >
                  <View style={styles.prefixWrap}>
                    <Text style={styles.flag}>🇮🇳</Text>
                    <Text style={styles.prefix}>+91</Text>
                  </View>
                  <TextInput
                    ref={phoneRef}
                    value={formatPhone(mobile)}
                    onChangeText={(t) => {
                      setMobile(t.replace(/\D/g, "").slice(0, 10));
                      setMessage("");
                    }}
                    onFocus={() => setPhoneFocused(true)}
                    onBlur={() => setPhoneFocused(false)}
                    placeholder="98765 43210"
                    placeholderTextColor={FAINT}
                    keyboardType="number-pad"
                    inputMode="numeric"
                    maxLength={11}
                    autoComplete="tel-national"
                    textContentType="telephoneNumber"
                    showSoftInputOnFocus
                    selectionColor={GOLD}
                    style={styles.phoneInput}
                  />
                  {phoneValid && (
                    <Ionicons
                      name="checkmark-circle"
                      size={22}
                      color={GOLD}
                      style={{ marginRight: 12 }}
                    />
                  )}
                </Pressable>

                <TouchableOpacity
                  style={styles.termsRow}
                  activeOpacity={0.75}
                  onPress={() => {
                    setAccepted((v) => !v);
                    setTermsError(false);
                    setMessage("");
                  }}
                >
                  <View style={[styles.checkbox, accepted && styles.checkboxChecked, termsError && !accepted && styles.checkboxError]}>
                    {accepted && <Ionicons name="checkmark" size={15} color="#fff" />}
                  </View>
                  {/* Terms/Privacy ke links hata diye (route match nahi ho raha tha) */}
                  <Text style={styles.termsText}>
                    I agree to the <Text style={styles.termsLink}>Terms of Use</Text> and{" "}
                    <Text style={styles.termsLink}>Privacy Policy</Text>, and confirm I am 18 or older.
                  </Text>
                </TouchableOpacity>

                <TouchableOpacity
                  style={[styles.submitButton, !canContinue && styles.submitDisabled]}
                  onPress={requestOtp}
                  disabled={!canContinue}
                  activeOpacity={0.85}
                >
                  {loading ? (
                    <View style={styles.loadingRow}>
                      <ActivityIndicator size="small" color="#fff" />
                      <Text style={styles.submitText}>Sending code…</Text>
                    </View>
                  ) : (
                    <View style={styles.loadingRow}>
                      <Text style={styles.submitText}>Get OTP</Text>
                      <Ionicons name="arrow-forward" size={18} color={GOLD} />
                    </View>
                  )}
                </TouchableOpacity>
              </>
            ) : (
              <>
                <Text style={styles.title}>Verify your number</Text>
                <Text style={styles.subtitle}>
                  Enter the 6-digit code sent to{" "}
                  <Text style={styles.subtitleStrong}>{"+91\u00A0" + formatPhone(mobile).replace(" ", "\u00A0")}</Text>
                </Text>
                <TouchableOpacity onPress={goToPhone} hitSlop={8} style={styles.editRow}>
                  <Ionicons name="create-outline" size={14} color={GOLD_DARK} />
                  <Text style={styles.editText}>Change number</Text>
                </TouchableOpacity>

                <Text style={styles.fieldLabel}>Verification code</Text>

                <Animated.View style={{ transform: [{ translateX: shake }] }}>
                  <Pressable onPress={() => otpRef.current?.focus()} style={styles.otpRow}>
                    {Array.from({ length: 6 }).map((_, i) => {
                      const char = otp[i];
                      const active = otpFocused && i === Math.min(otp.length, 5);
                      return (
                        <View
                          key={i}
                          style={[
                            styles.otpBox,
                            !!char && styles.otpBoxFilled,
                            active && styles.otpBoxActive,
                            otpError && styles.otpBoxError,
                          ]}
                        >
                          <Text style={styles.otpChar}>{char || ""}</Text>
                        </View>
                      );
                    })}
                    <TextInput
                      ref={otpRef}
                      value={otp}
                      onChangeText={handleOtpChange}
                      onFocus={() => setOtpFocused(true)}
                      onBlur={() => setOtpFocused(false)}
                      keyboardType="number-pad"
                      inputMode="numeric"
                      maxLength={6}
                      autoFocus
                      caretHidden
                      autoComplete="sms-otp"
                      textContentType="oneTimeCode"
                      style={styles.otpHidden}
                    />
                  </Pressable>
                </Animated.View>

                <TouchableOpacity
                  style={[styles.submitButton, !canVerify && styles.submitDisabled]}
                  onPress={() => verifyOtp()}
                  disabled={!canVerify}
                  activeOpacity={0.85}
                >
                  {loading ? (
                    <View style={styles.loadingRow}>
                      <ActivityIndicator size="small" color="#fff" />
                      <Text style={styles.submitText}>Verifying…</Text>
                    </View>
                  ) : (
                    <View style={styles.loadingRow}>
                      <Text style={styles.submitText}>Verify & continue</Text>
                      <Ionicons name="arrow-forward" size={18} color={GOLD} />
                    </View>
                  )}
                </TouchableOpacity>

                <View style={styles.resendRow}>
                  <Text style={styles.resendText}>Didn’t receive a code?</Text>
                  {resends >= MAX_RESENDS ? (
                    <Text style={styles.resendLimit}>Resend limit reached</Text>
                  ) : (
                    <TouchableOpacity
                      onPress={requestOtp}
                      disabled={loading || cooldown > 0}
                      activeOpacity={0.7}
                      style={[styles.resendBtn, (loading || cooldown > 0) && { opacity: 0.6 }]}
                    >
                      <Ionicons name="refresh" size={14} color={GOLD_DARK} />
                      <Text style={styles.resendBtnText}>
                        {cooldown > 0 ? `Resend in 0:${String(cooldown).padStart(2, "0")}` : "Resend OTP"}
                      </Text>
                    </TouchableOpacity>
                  )}
                </View>
              </>
            )}

            {!!message && (
              <View
                style={[
                  styles.messageBox,
                  statusKind === "error" ? styles.messageError : styles.messageInfo,
                ]}
              >
                <Ionicons
                  name={statusKind === "error" ? "alert-circle" : "checkmark-circle"}
                  size={18}
                  color={statusKind === "error" ? RED : NAVY}
                  style={{ marginTop: 1 }}
                />
                <View style={{ flex: 1 }}>
                  <Text
                    style={[
                      styles.messageText,
                      { color: statusKind === "error" ? RED : NAVY },
                    ]}
                  >
                    {message}
                  </Text>
                </View>
              </View>
            )}
          </View>

          {!keyboardOpen && (
            <View style={styles.benefits}>
              {BENEFITS.map((b) => (
                <View key={b.title} style={styles.benefit}>
                  <View style={styles.benefitIcon}>
                    <Ionicons name={b.icon} size={18} color={GOLD_DARK} />
                  </View>
                  <Text style={styles.benefitTitle}>{b.title}</Text>
                  <Text style={styles.benefitText}>{b.text}</Text>
                </View>
              ))}
            </View>
          )}

          <View style={styles.footer}>
            <Ionicons name="lock-closed-outline" size={13} color={GOLD} />
            <Text style={styles.footerText}>
              Your number is used only to secure your account.
            </Text>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: "#fff" },

  hero: {
    flexDirection: "row",
    alignItems: "center",
    paddingBottom: 14,
    paddingHorizontal: 16,
    backgroundColor: "#fff",
  },
  heroSide: { width: 42, height: 42, justifyContent: "center" },
  heroCenter: { flex: 1, alignItems: "center", justifyContent: "center", paddingHorizontal: 6 },
  logo: { width: "100%", maxWidth: 250, height: 52 },
  logoSmall: { width: "100%", maxWidth: 190, height: 38 },
  logoFallback: {
    height: 56,
    width: 56,
    borderRadius: 18,
    backgroundColor: GOLD_SOFT,
    borderWidth: 1,
    borderColor: GOLD_LINE,
    alignItems: "center",
    justifyContent: "center",
  },
  logoFallbackSmall: { height: 40, width: 40, borderRadius: 13 },
  heroLine: { height: 1, backgroundColor: BORDER, alignItems: "center" },
  heroLineGold: { marginTop: -1, width: 56, height: 3, borderRadius: 2, backgroundColor: GOLD },

  backBtn: {
    width: 42,
    height: 42,
    borderRadius: 14,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "#fff",
    borderWidth: 1,
    borderColor: GOLD_LINE,
    shadowColor: NAVY,
    shadowOpacity: 0.08,
    shadowRadius: 6,
    shadowOffset: { width: 0, height: 2 },
    elevation: 2,
  },

  body: {
    flexGrow: 1,
    width: "100%",
    maxWidth: 520,
    alignSelf: "center",
  },
  card: {
    paddingHorizontal: 20,
    paddingTop: 20,
    paddingBottom: 24,
    backgroundColor: "#fff",
    borderBottomWidth: 1,
    borderBottomColor: "#ece7d8",
  },

  stepRow: { marginBottom: 16, flexDirection: "row", alignItems: "center", gap: 6 },
  stepBar: { height: 4, width: 28, borderRadius: 2, backgroundColor: "#e8e9ee" },
  stepBarOn: { backgroundColor: GOLD },
  stepText: { marginLeft: 6, fontSize: 11.5, fontWeight: "600", color: FAINT },

  title: { fontSize: 24, lineHeight: 30, fontWeight: "800", color: NAVY, letterSpacing: -0.5 },
  subtitle: { marginTop: 6, fontSize: 14, lineHeight: 20, color: MUTED },
  subtitleStrong: { fontWeight: "800", color: NAVY },
  editRow: { marginTop: 8, alignSelf: "flex-start", flexDirection: "row", alignItems: "center", gap: 5 },
  editText: { fontSize: 13, fontWeight: "700", color: GOLD_DARK },

  labelRow: { marginTop: 22, marginBottom: 8, flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  fieldLabel: { fontSize: 13, fontWeight: "700", color: INK },
  counter: { fontSize: 12, fontWeight: "600", color: FAINT },

  phoneRow: {
    flexDirection: "row",
    alignItems: "center",
    height: 56,
    borderRadius: 14,
    borderWidth: 1.5,
    borderColor: BORDER,
    backgroundColor: "#fff",
  },
  inputFocused: { borderColor: GOLD, backgroundColor: "#fffdf8" },
  inputValid: { borderColor: GOLD_LINE },
  prefixWrap: {
    height: "100%",
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 14,
    borderRightWidth: 1,
    borderRightColor: "#eceef2",
    backgroundColor: "#fafaf7",
    borderTopLeftRadius: 12,
    borderBottomLeftRadius: 12,
  },
  flag: { fontSize: 17 },
  prefix: { fontSize: 15.5, fontWeight: "700", color: NAVY },
  phoneInput: {
    flex: 1,
    height: "100%",
    paddingHorizontal: 14,
    paddingVertical: 0,
    fontSize: 17,
    fontWeight: "600",
    letterSpacing: 0.6,
    color: NAVY,
  },

  otpRow: { marginTop: 2, flexDirection: "row", justifyContent: "space-between", gap: 8 },
  otpBox: {
    flex: 1,
    height: 58,
    maxWidth: 56,
    borderRadius: 14,
    borderWidth: 1.5,
    borderColor: BORDER,
    backgroundColor: "#fff",
    alignItems: "center",
    justifyContent: "center",
  },
  otpBoxFilled: { borderColor: GOLD_LINE, backgroundColor: GOLD_SOFT },
  otpBoxActive: { borderColor: GOLD, backgroundColor: "#fffdf8" },
  otpBoxError: { borderColor: RED, backgroundColor: "#fff5f5" },
  otpChar: { fontSize: 24, fontWeight: "800", color: NAVY },
  otpHidden: { position: "absolute", width: "100%", height: "100%", opacity: 0 },

  termsRow: {
    marginTop: 18,
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 12,
  },
  checkbox: {
    width: 22,
    height: 22,
    borderRadius: 7,
    borderWidth: 1.5,
    borderColor: "#b9c1cf",
    marginTop: 1,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "#fff",
  },
  checkboxChecked: { backgroundColor: NAVY, borderColor: NAVY },
  checkboxError: { borderColor: RED, backgroundColor: "#fff5f5" },
  termsText: { flex: 1, fontSize: 12.5, lineHeight: 19, color: MUTED },
  termsLink: { color: GOLD_DARK, fontWeight: "700", fontSize: 12.5 },

  submitButton: {
    marginTop: 20,
    minHeight: 54,
    borderRadius: 14,
    backgroundColor: NAVY,
    paddingVertical: 14,
    paddingHorizontal: 16,
    alignItems: "center",
    justifyContent: "center",
  },
  submitDisabled: { opacity: 0.4 },
  loadingRow: { flexDirection: "row", alignItems: "center", gap: 8 },
  submitText: { fontSize: 16, fontWeight: "800", color: "#fff", letterSpacing: 0.2 },

  resendRow: { marginTop: 18, flexDirection: "row", flexWrap: "wrap", justifyContent: "center", alignItems: "center", gap: 8 },
  resendBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 999,
    backgroundColor: GOLD_SOFT,
    borderWidth: 1,
    borderColor: GOLD_LINE,
  },
  resendBtnText: { fontSize: 12.5, fontWeight: "700", color: GOLD_DARK },
  resendLimit: { fontSize: 12.5, fontWeight: "700", color: RED },
  resendText: { fontSize: 13, color: MUTED },

  messageBox: {
    marginTop: 16,
    flexDirection: "row",
    gap: 8,
    borderRadius: 12,
    borderWidth: 1,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  messageError: { borderColor: "#f3c9c9", backgroundColor: "#fff5f5" },
  messageInfo: { borderColor: NAVY_LINE, backgroundColor: NAVY_SOFT },
  messageText: { fontSize: 12.5, lineHeight: 18 },

  benefits: { marginTop: 24, paddingHorizontal: 16, flexDirection: "row", gap: 10 },
  benefit: { flex: 1, alignItems: "center", paddingHorizontal: 4 },
  benefitIcon: {
    width: 40,
    height: 40,
    borderRadius: 14,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: GOLD_SOFT,
    borderWidth: 1,
    borderColor: GOLD_LINE,
  },
  benefitTitle: { marginTop: 8, fontSize: 12.5, fontWeight: "800", color: NAVY, textAlign: "center" },
  benefitText: { marginTop: 2, fontSize: 11.5, color: MUTED, textAlign: "center" },

  footer: {
    marginTop: 24,
    paddingHorizontal: 16,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
  },
  footerText: { fontSize: 11.5, fontWeight: "600", color: FAINT },
});