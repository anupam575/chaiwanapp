import axios, {
  AxiosError,
  InternalAxiosRequestConfig,
} from "axios";
import { Platform } from "react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";
import * as SecureStore from "expo-secure-store";
import * as Crypto from "expo-crypto";

/* =========================================================
   TYPE AUGMENTATION -- custom fields on axios config
========================================================= */
declare module "axios" {
  export interface InternalAxiosRequestConfig {
    _retry?: boolean;
    _retryCount?: number;
    _transientRetryCount?: number;
  }
}

/* =========================================================
   TYPES
========================================================= */
interface NormalizedError {
  isCancelled?: boolean;
  isNetworkError?: boolean;
  status: number | null;
  code: string;
  message: string;
  fieldErrors?: Record<string, string[]> | null;
  requestId?: string;
  raw: unknown;
}

interface AuthEventDetail {
  reason?: string;
}

interface ApiErrorResponseData {
  code?: string;
  message?: string;
  error?: string;
  errors?: Record<string, string[]>;
  fieldErrors?: Record<string, string[]>;
}

interface RefreshTokenResponseData {
  accessToken?: string;
  refreshToken?: string;
}

/* =========================================================
   ENV / CONFIG

   .env (project root, src ke andar nahi):
   EXPO_PUBLIC_API_URL=https://ecomapi.disgenservices.in/api/v1

   .env badalne ke baad: npx expo start -c
========================================================= */
const FALLBACK_API_URL = "https://ecomapi.disgenservices.in/api/v1";

const ENV_URL = process.env.EXPO_PUBLIC_API_URL?.trim();
const BASE_URL = (ENV_URL || FALLBACK_API_URL).replace(/\/+$/, "");

const IS_DEV = __DEV__;

// Bearer-token auth ke liye false rakho. Sirf tab true karo jab backend
// cookie-based session use kare (aur web par CORS credentials allow ho).
const WITH_CREDENTIALS = false;

if (!ENV_URL) {
  console.error(
    "EXPO_PUBLIC_API_URL missing -- fallback use ho raha hai:",
    FALLBACK_API_URL
  );
}

const devLog = (...args: unknown[]): void => {
  if (IS_DEV) console.log(...args);
};

devLog("[axios] BASE_URL:", BASE_URL);

/* =========================================================
   AUTH EVENT BUS
   EventTarget RN mein reliably available nahi hota, isliye
   simple custom emitter.
========================================================= */
type AuthListener = (detail: AuthEventDetail) => void;

class SimpleEmitter {
  private listeners: Record<string, AuthListener[]> = {};

  on(type: string, listener: AuthListener) {
    if (!this.listeners[type]) this.listeners[type] = [];
    this.listeners[type].push(listener);
    return () => this.off(type, listener);
  }

  off(type: string, listener: AuthListener) {
    this.listeners[type] = (this.listeners[type] || []).filter(
      (l) => l !== listener
    );
  }

  emit(type: string, detail: AuthEventDetail) {
    (this.listeners[type] || []).forEach((l) => l(detail));
  }
}

export const authEvents = new SimpleEmitter();

const emitAuthEvent = (type: string, detail: AuthEventDetail = {}): void => {
  authEvents.emit(type, detail);
};

/* =========================================================
   SECURE TOKEN STORAGE

   Android/iOS: expo-secure-store (Keystore / Keychain)
   Web: SecureStore available nahi hai, isliye AsyncStorage
   (localStorage) fallback.
========================================================= */
const ACCESS_TOKEN_KEY = "app_access_token";
const REFRESH_TOKEN_KEY = "app_refresh_token";

const IS_WEB = Platform.OS === "web";

const secureStorage = {
  async getItem(key: string): Promise<string | null> {
    try {
      if (IS_WEB) return await AsyncStorage.getItem(key);
      return await SecureStore.getItemAsync(key);
    } catch (err) {
      devLog("Storage read failed:", key, err);
      return null;
    }
  },
  async setItem(key: string, value: string): Promise<void> {
    try {
      if (IS_WEB) await AsyncStorage.setItem(key, value);
      else await SecureStore.setItemAsync(key, value);
    } catch (err) {
      devLog("Storage write failed:", key, err);
    }
  },
  async removeItem(key: string): Promise<void> {
    try {
      if (IS_WEB) await AsyncStorage.removeItem(key);
      else await SecureStore.deleteItemAsync(key);
    } catch (err) {
      devLog("Storage delete failed:", key, err);
    }
  },
};

export const tokenStorage = {
  getAccessToken: (): Promise<string | null> =>
    secureStorage.getItem(ACCESS_TOKEN_KEY),

  getRefreshToken: (): Promise<string | null> =>
    secureStorage.getItem(REFRESH_TOKEN_KEY),

  async setTokens(accessToken?: string, refreshToken?: string): Promise<void> {
    if (accessToken) await secureStorage.setItem(ACCESS_TOKEN_KEY, accessToken);
    if (refreshToken) await secureStorage.setItem(REFRESH_TOKEN_KEY, refreshToken);
  },

  async clearTokens(): Promise<void> {
    await Promise.all([
      secureStorage.removeItem(ACCESS_TOKEN_KEY),
      secureStorage.removeItem(REFRESH_TOKEN_KEY),
    ]);
  },
};

/* =========================================================
   REFRESH STATE
========================================================= */
let isRefreshing = false;
let failedQueue: Array<{
  resolve: () => void;
  reject: (reason?: unknown) => void;
}> = [];
const MAX_REFRESH_RETRY = 1;

const processQueue = (error: unknown): void => {
  failedQueue.forEach(({ resolve, reject }) => {
    if (error) reject(error);
    else resolve();
  });
  failedQueue = [];
};

/* =========================================================
   DEVICE ID (persistent per-device identifier)
========================================================= */
const DEVICE_ID_KEY = "app_device_id";
let DEVICE_ID: string | null = null;

async function initDeviceId(): Promise<void> {
  try {
    let deviceId = await AsyncStorage.getItem(DEVICE_ID_KEY);
    if (!deviceId) {
      deviceId = Crypto.randomUUID();
      await AsyncStorage.setItem(DEVICE_ID_KEY, deviceId);
    }
    DEVICE_ID = deviceId;
  } catch {
    DEVICE_ID = null; // storage blocked -- backend null handle karta hai
  }
}

const deviceIdReady = initDeviceId();

/* =========================================================
   REFRESH MUTEX (simple in-memory lock)
========================================================= */
const LAST_REFRESH_KEY = "app_last_refresh_ts";
const REFRESH_DEBOUNCE_MS = 2000;

let refreshLockPromise: Promise<void> = Promise.resolve();

async function getLastRefreshTs(): Promise<number> {
  try {
    const val = await AsyncStorage.getItem(LAST_REFRESH_KEY);
    return Number(val) || 0;
  } catch {
    return 0;
  }
}

async function setLastRefreshTs(): Promise<void> {
  try {
    await AsyncStorage.setItem(LAST_REFRESH_KEY, String(Date.now()));
  } catch {
    // ignore
  }
}

async function refreshTokenOnce(): Promise<void> {
  const run = refreshLockPromise.then(async () => {
    const sinceLastRefresh = Date.now() - (await getLastRefreshTs());
    if (sinceLastRefresh < REFRESH_DEBOUNCE_MS) {
      devLog("Skipping refresh -- refreshed moments ago");
      return;
    }
    await deviceIdReady;

    const storedRefreshToken = await tokenStorage.getRefreshToken();
    devLog("REFRESH: token present?", !!storedRefreshToken);

    // FIX: backend route POST hai (router.route("/refresh-token").post(...)),
    // pehle yahan GET tha -> 404 -> logout.
    // axios.post(url, body, config) -- headers teesre argument mein jaate hain.
    const response = await refreshAPI.post<RefreshTokenResponseData>(
      "/refresh-token",
      {},
      {
        headers: {
          ...(DEVICE_ID ? { "X-Device-Id": DEVICE_ID } : {}),
          ...(storedRefreshToken
            ? { Authorization: `Bearer ${storedRefreshToken}` }
            : {}),
        },
      }
    );

    const { accessToken, refreshToken } = response.data || {};
    if (accessToken || refreshToken) {
      await tokenStorage.setTokens(accessToken, refreshToken);
    }

    await setLastRefreshTs();
  });

  refreshLockPromise = run.catch(() => {});
  return run;
}

/* =========================================================
   NORMALIZED ERROR SHAPE
========================================================= */
function normalizeError(
  error: AxiosError<ApiErrorResponseData> | any
): NormalizedError {
  if (axios.isCancel(error) || error.code === "ERR_CANCELED") {
    return {
      isCancelled: true,
      status: null,
      code: "REQUEST_CANCELLED",
      message: "Request was cancelled.",
      requestId: error.config?.headers?.["X-Request-Id"],
      raw: error,
    };
  }

  if (!error.response) {
    return {
      isNetworkError: true,
      status: null,
      code: error.code === "ECONNABORTED" ? "TIMEOUT" : "NETWORK_ERROR",
      message:
        error.code === "ECONNABORTED"
          ? "Request timed out. Please try again."
          : "Network error. Please check your internet connection.",
      requestId: error.config?.headers?.["X-Request-Id"],
      raw: error,
    };
  }

  const status = error.response.status;
  const data: ApiErrorResponseData =
    (error.response.data as ApiErrorResponseData) || {};

  return {
    isNetworkError: false,
    isCancelled: false,
    status,
    code: data.code || `HTTP_${status}`,
    message:
      data.message ||
      data.error ||
      (typeof data === "string" ? data : null) ||
      "Something went wrong. Please try again.",
    fieldErrors: data.errors || data.fieldErrors || null,
    requestId: error.config?.headers?.["X-Request-Id"],
    raw: error,
  };
}

/* =========================================================
   REQUEST ID
========================================================= */
function genRequestId(): string {
  return Crypto.randomUUID();
}

/* =========================================================
   AXIOS INSTANCES
========================================================= */
const API = axios.create({
  baseURL: BASE_URL,
  withCredentials: WITH_CREDENTIALS,
  timeout: 15000,
});

const refreshAPI = axios.create({
  baseURL: BASE_URL,
  withCredentials: WITH_CREDENTIALS,
  timeout: 10000,
});

/* =========================================================
   REQUEST INTERCEPTOR
========================================================= */
API.interceptors.request.use(async (config: InternalAxiosRequestConfig) => {
  await deviceIdReady;

  config.headers =
    config.headers || ({} as InternalAxiosRequestConfig["headers"]);
  config.headers["X-Request-Id"] =
    config.headers["X-Request-Id"] || genRequestId();

  if (DEVICE_ID) {
    config.headers["X-Device-Id"] = DEVICE_ID;
  }

  if (!config.headers.Authorization) {
    const accessToken = await tokenStorage.getAccessToken();
    if (accessToken) {
      config.headers.Authorization = `Bearer ${accessToken}`;
    }
  }

  if (typeof FormData !== "undefined" && config.data instanceof FormData) {
    delete config.headers["Content-Type"];
  } else {
    config.headers["Content-Type"] = "application/json";
  }

  devLog(
    "[axios] REQUEST:",
    (config.method || "get").toUpperCase(),
    `${config.baseURL ?? ""}${config.url ?? ""}`
  );

  return config;
});

/* =========================================================
   RETRY CONFIG
========================================================= */
const RETRYABLE_STATUS = new Set([502, 503, 504]);
const IDEMPOTENT_METHODS = new Set(["get", "head", "options", "put", "delete"]);
const MAX_TRANSIENT_RETRIES = 2;

// In endpoints pe 401 ka matlab "galat credentials" hai, token expiry nahi --
// inpe refresh flow / logout trigger nahi hona chahiye.
const NO_REFRESH_URLS = ["/login", "/register", "/otp/send", "/otp/verify"];

function shouldRetryTransient(
  error: AxiosError,
  config: InternalAxiosRequestConfig
): boolean {
  const method = (config.method || "get").toLowerCase();
  if (!IDEMPOTENT_METHODS.has(method)) return false;

  const isNetwork = !error.response;
  const isRetryableStatus =
    !!error.response && RETRYABLE_STATUS.has(error.response.status);

  return isNetwork || isRetryableStatus;
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/* =========================================================
   FORCE LOGOUT
========================================================= */
function forceLogout(reason: string = "Session expired"): void {
  processQueue(new Error(reason));
  isRefreshing = false;
  void tokenStorage.clearTokens();
  emitAuthEvent("logout", { reason });
}

/* =========================================================
   RESPONSE INTERCEPTOR
========================================================= */
API.interceptors.response.use(
  (response) => {
    devLog(
      "[axios] RESPONSE:",
      response.status,
      `${response.config.baseURL ?? ""}${response.config.url ?? ""}`
    );
    return response;
  },

  async (error: AxiosError<ApiErrorResponseData>) => {
    const originalRequest = error.config as
      | InternalAxiosRequestConfig
      | undefined;

    if (axios.isCancel(error) || error.code === "ERR_CANCELED") {
      return Promise.reject(normalizeError(error));
    }

    // Asli error dikhane ke liye (Android debugging)
    devLog(
      "[axios] ERROR:",
      `${originalRequest?.baseURL ?? ""}${originalRequest?.url ?? ""}`,
      "| code:",
      error.code,
      "| status:",
      error.response?.status,
      "| message:",
      error.message
    );

    if (!originalRequest) {
      return Promise.reject(normalizeError(error));
    }

    const status = error.response?.status;

    if (originalRequest.url?.includes("/refresh-token")) {
      forceLogout("Refresh token invalid");
      return Promise.reject(normalizeError(error));
    }

    const skipRefresh = NO_REFRESH_URLS.some((u) =>
      originalRequest.url?.includes(u)
    );

    /* ---------- 401: refresh-token flow ---------- */
    if (status === 401 && !originalRequest._retry && !skipRefresh) {
      originalRequest._retryCount = (originalRequest._retryCount || 0) + 1;

      if (originalRequest._retryCount > MAX_REFRESH_RETRY) {
        forceLogout("Max refresh attempts exceeded");
        return Promise.reject(normalizeError(error));
      }

      originalRequest._retry = true;

      if (isRefreshing) {
        return new Promise<void>((resolve, reject) => {
          failedQueue.push({ resolve, reject });
        }).then(() => {
          delete originalRequest.headers?.Authorization;
          return API(originalRequest);
        });
      }

      isRefreshing = true;

      try {
        devLog("Requesting refresh-token lock...");
        await refreshTokenOnce();
        devLog("Refresh token success");

        // Naya access token attach ho, isliye purana header hatao
        delete originalRequest.headers?.Authorization;

        processQueue(null);
        return API(originalRequest);
      } catch (refreshError: any) {
        const refreshStatus = refreshError?.response?.status;
        const refreshCode = refreshError?.response?.data?.code;

        // Asli reason dikhao (pehle sirf "failed" print hota tha)
        devLog(
          "REFRESH ERR:",
          refreshStatus,
          JSON.stringify(refreshError?.response?.data),
          refreshError?.message
        );

        if (refreshStatus === 409 && refreshCode === "CONCURRENT_REFRESH") {
          devLog("Concurrent refresh detected -- retrying original request");
          await delay(300);
          processQueue(null);
          delete originalRequest.headers?.Authorization;
          return API(originalRequest);
        }

        // Sirf auth failure (401/403) par logout. Network error / timeout /
        // 5xx par user ko logout mat karo -- token abhi valid ho sakta hai.
        if (refreshStatus === 401 || refreshStatus === 403) {
          devLog("Refresh token failed, logging out...");
          forceLogout("Refresh token request failed");
        } else {
          devLog("Refresh failed (non-auth error), NOT logging out");
          processQueue(refreshError);
        }

        return Promise.reject(normalizeError(refreshError));
      } finally {
        isRefreshing = false;
      }
    }

    /* ---------- Transient errors: retry with backoff ---------- */
    if (shouldRetryTransient(error, originalRequest)) {
      originalRequest._transientRetryCount =
        (originalRequest._transientRetryCount || 0) + 1;

      if (originalRequest._transientRetryCount <= MAX_TRANSIENT_RETRIES) {
        const backoffMs = 500 * 2 ** (originalRequest._transientRetryCount - 1);
        devLog(
          `[axios] Transient error (${status || "network"}), retry #${originalRequest._transientRetryCount} in ${backoffMs}ms`
        );
        await delay(backoffMs);
        return API(originalRequest);
      }
    }

    if (status === 403) {
      devLog("Forbidden:", error.response?.data?.message);
    }

    if (status && status >= 500) {
      devLog("Server error:", status, error.response?.data);
    }

    return Promise.reject(normalizeError(error));
  }
);

/* =========================================================
   HELPER: create a cancellable request
========================================================= */
export function createAbortController(): AbortController {
  return new AbortController();
}

export default API;
export { refreshAPI, BASE_URL };