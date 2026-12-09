import React, { useEffect, useMemo, useRef, type ReactNode } from "react";
import { ActivityIndicator, StyleSheet, Text, View } from "react-native";
import { usePathname, useRouter, type Href } from "expo-router";
import { useSelector } from "react-redux";
import type { RootState } from "@/redux/store";

// ============================================================
// CONFIG  (expo-router: routes are URL-like paths, groups like
// "(app)" are NOT part of the path)
// ============================================================

/**
 * Routes that do not require authentication.
 * ⚠️ Adjust to your actual login / register screens.
 */
const PUBLIC_ROUTES: string[] = ["/login", "/register", "/forgot-password"];

/**
 * Default route for unauthenticated/unauthorized users.
 */
const DEFAULT_REDIRECT = "/";

// ============================================================
// TYPES
// ============================================================
type RedirectTarget =
  | string
  | { pathname: string; params?: Record<string, string> };

interface ProtectedRouteProps {
  children: ReactNode;
  /** Role keys that may see this screen. Empty = no role restriction. */
  allowedRoles?: string[];
  /**
   * Where to send unauthenticated users: a path like "/login", or
   * { pathname: "/login", params: { redirect: "/shipping" } }
   */
  redirectTo?: RedirectTarget;
}

interface AuthUser {
  role?: {
    id?: number;
    roleKey?: string;
    roleName?: string;
  };
  [key: string]: unknown;
}

interface AuthState {
  user?: AuthUser | null;
  authChecked?: boolean;
  isAuthenticated?: boolean;
  loading?: boolean;
}

/**
 * ProtectedRoute
 *
 * Responsibilities:
 * 1. Wait until authentication state has been checked.
 * 2. Allow public routes without authentication.
 * 3. Redirect unauthenticated users.
 * 4. Validate the user's role when allowedRoles are provided.
 * 5. Prevent duplicate/looping redirects.
 */
const ProtectedRoute = ({
  children,
  allowedRoles = [],
  redirectTo = DEFAULT_REDIRECT,
}: ProtectedRouteProps) => {
  const router = useRouter();
  const pathname = usePathname();

  const { user, authChecked, isAuthenticated, loading } = useSelector(
    (state: RootState) => (state as unknown as { auth: AuthState }).auth
  );

  /**
   * Prevent multiple redirects during the same render lifecycle.
   */
  const isRedirectingRef = useRef(false);

  /**
   * Check whether the current route is public.
   */
  const isPublicRoute = useMemo(
    () => PUBLIC_ROUTES.some((route) => pathname.startsWith(route)),
    [pathname]
  );

  /**
   * user: { role: { id: 3, roleKey: "partner", roleName: "partner" } }
   */
  const roleKey = user?.role?.roleKey || "";

  /**
   * If allowedRoles is empty, no role restriction is applied.
   */
  const isRoleAllowed = allowedRoles.length === 0 || allowedRoles.includes(roleKey);

  // Stable dependency for the effect (redirectTo may be an object)
  const redirectKey = JSON.stringify(redirectTo);

  /**
   * Authentication + authorization handling.
   */
  useEffect(() => {
    // Authentication state is not ready yet.
    if (!authChecked || loading) return;

    // Public routes do not require authentication.
    if (isPublicRoute) return;

    // User is not authenticated.
    if (!isAuthenticated) {
      if (!isRedirectingRef.current) {
        isRedirectingRef.current = true;
        router.replace(redirectTo as Href);
      }
      return;
    }

    // Authenticated, but not allowed in this protected area.
    if (!isRoleAllowed) {
      if (!isRedirectingRef.current) {
        isRedirectingRef.current = true;
        router.replace(DEFAULT_REDIRECT as Href);
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    authChecked,
    loading,
    isAuthenticated,
    isPublicRoute,
    isRoleAllowed,
    pathname,
    router,
    redirectKey,
  ]);

  /**
   * Reset the redirect lock when the pathname changes, so a new
   * navigation performs its own authorization check.
   */
  useEffect(() => {
    isRedirectingRef.current = false;
  }, [pathname]);

  // Public route: render immediately.
  if (isPublicRoute) {
    return <>{children}</>;
  }

  // Authentication state is still being initialized.
  if (!authChecked || loading) {
    return (
      <View style={styles.center}>
        <ActivityIndicator size="small" />
        <Text style={styles.text}>Checking authorization...</Text>
      </View>
    );
  }

  // Not authenticated: the effect above redirects. Render nothing meanwhile.
  if (!isAuthenticated) return null;

  // Authenticated but missing the required role: effect redirects.
  if (!isRoleAllowed) return null;

  return <>{children}</>;
};

export default ProtectedRoute;

const styles = StyleSheet.create({
  center: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    gap: 12,
  },
  text: { fontSize: 16 },
});
