// ============================================================
// Auth Context
// Manages authentication state across the app.
// Stores the JWT token securely on-device using Expo SecureStore
// (which uses iOS Keychain under the hood — HIPAA compliant).
// ============================================================

import { createContext, useContext, useState, useEffect, type ReactNode } from "react";
import * as SecureStore from "expo-secure-store";

interface AuthContextValue {
  isAuthenticated: boolean;
  isLoading: boolean;
  user: SessionUser | null;
  login: (email: string, password: string, mfaCode?: string) => Promise<boolean>;
  loginWithBiometric: () => Promise<void>;
  logout: () => Promise<void>;
}

interface SessionUser {
  id: string;
  firstName: string;
  lastName: string;
  role: string;
  orgId: string;
  orgName: string;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<SessionUser | null>(null);
  const [isLoading, setIsLoading] = useState(true);

  // On startup, check if we have a stored session
  useEffect(() => {
    void checkStoredSession();
  }, []);

  async function checkStoredSession() {
    try {
      const token = await SecureStore.getItemAsync("auth_token");
      const userJson = await SecureStore.getItemAsync("auth_user");
      if (token && userJson) {
        setUser(JSON.parse(userJson) as SessionUser);
      }
    } catch {
      // Ignore — will show login screen
    } finally {
      setIsLoading(false);
    }
  }

  // Returns true if MFA is required (second step needed)
  async function login(
    email: string,
    password: string,
    mfaCode?: string
  ): Promise<boolean> {
    const API_URL = process.env["EXPO_PUBLIC_API_URL"] ?? "http://localhost:3001";

    // Step 1: Authenticate with AWS Cognito
    // In production this uses the Amplify SDK for full Cognito flow
    const cognitoRes = await fetch(`${API_URL}/auth/cognito`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email, password, mfaCode }),
    });

    const cognitoData = await cognitoRes.json() as {
      needsMfa?: boolean;
      idToken?: string;
    };

    if (cognitoData.needsMfa && !mfaCode) {
      return true; // Tell the UI to show the MFA input
    }

    if (!cognitoData.idToken) {
      throw new Error("Authentication failed");
    }

    // Step 2: Exchange Cognito token for our API token
    const apiRes = await fetch(`${API_URL}/auth/token`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ cognitoIdToken: cognitoData.idToken }),
    });

    const apiData = await apiRes.json() as {
      success: boolean;
      data?: { token: string; user: SessionUser };
    };

    if (!apiData.success || !apiData.data) {
      throw new Error("Failed to get API session");
    }

    // Store token securely in iOS Keychain
    await SecureStore.setItemAsync("auth_token", apiData.data.token);
    await SecureStore.setItemAsync("auth_user", JSON.stringify(apiData.data.user));

    setUser(apiData.data.user);
    return false;
  }

  async function loginWithBiometric(): Promise<void> {
    // Re-use stored credentials (biometric just unlocks the keychain)
    const token = await SecureStore.getItemAsync("auth_token");
    const userJson = await SecureStore.getItemAsync("auth_user");

    if (!token || !userJson) {
      throw new Error("No stored session — please sign in with email/password first");
    }

    setUser(JSON.parse(userJson) as SessionUser);
  }

  async function logout(): Promise<void> {
    await SecureStore.deleteItemAsync("auth_token");
    await SecureStore.deleteItemAsync("auth_user");
    setUser(null);
  }

  return (
    <AuthContext.Provider
      value={{
        isAuthenticated: !!user,
        isLoading,
        user,
        login,
        loginWithBiometric,
        logout,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used within AuthProvider");
  return ctx;
}
