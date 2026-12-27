import React from "react";

import type { AuthConfig, AuthUser } from "../types";
import { useApiClient } from "./useApiClient";
import { returnedLoginError } from "../lib/navigation";

export function useAuth(onUnauthorized: () => void) {
  const [authChecked, setAuthChecked] = React.useState(false);
  const [authUser, setAuthUser] = React.useState<AuthUser | null>(null);
  const [authConfig, setAuthConfig] = React.useState<AuthConfig>({ local_login_enabled: true, oidc_enabled: false });
  const [loginError, setLoginError] = React.useState<string | null>(returnedLoginError);
  const [loginNotice, setLoginNotice] = React.useState<string | null>(null);
  const signedIn = React.useRef(false);
  const [themePreference, setThemePreference] = React.useState<AuthUser["theme_preference"]>("dark");

  const resetSession = React.useCallback(() => {
    // Only a session that was open can have ended; a rejected sign-in also answers 401.
    if (signedIn.current) setLoginNotice("Your session has ended. Sign in again.");
    signedIn.current = false;
    setAuthUser(null);
    onUnauthorized();
  }, [onUnauthorized]);

  const api = useApiClient(resetSession);

  React.useEffect(() => {
    Promise.all([api.getAuthConfig().catch(() => ({ local_login_enabled: true, oidc_enabled: false })), api.checkSession()])
      .then(([config, user]) => {
        setAuthConfig(config);
        setAuthUser(user);
        setAuthChecked(true);
      })
      .catch(() => {
        setLoginError("Cannot reach the ARMM server. Reload the page in a moment.");
        setAuthChecked(true);
      });
  }, [api]);

  React.useEffect(() => {
    if (authUser) {
      signedIn.current = true;
      setLoginNotice(null);
      setThemePreference(authUser.theme_preference);
      setAccentColor(authUser.accent_color ?? "green");
    }
  }, [authUser]);

  // Kept after sign-out, like the theme, so the sign-in page does not change color.
  const [accentColor, setAccentColor] = React.useState<NonNullable<AuthUser["accent_color"]>>("green");
  React.useEffect(() => {
    document.documentElement.dataset.accent = authUser?.accent_color ?? accentColor;
  }, [authUser?.accent_color, accentColor]);

  React.useEffect(() => {
    document.documentElement.dataset.theme = authUser?.theme_preference ?? themePreference;
  }, [authUser?.theme_preference, themePreference]);

  const login = React.useCallback(
    async (username: string, password: string) => {
      setLoginError(null);
      setLoginNotice(null);
      const user = await api.login(username, password);
      setAuthUser(user);
      setAuthChecked(true);
      return user;
    },
    [api],
  );

  const passwordChanged = React.useCallback(() => {
    signedIn.current = false;
    setLoginNotice("Password changed. Sign in with your new password.");
    setAuthUser(null);
  }, []);

  const logout = React.useCallback(async () => {
    signedIn.current = false;
    await api.logout().catch(() => null);
    resetSession();
  }, [api, resetSession]);

  return {
    api,
    authChecked,
    authUser,
    authConfig,
    themePreference,
    loginError,
    loginNotice,
    passwordChanged,
    setAuthUser,
    setLoginError,
    setAuthChecked,
    setThemePreference,
    login,
    logout,
    resetSession,
  };
}
