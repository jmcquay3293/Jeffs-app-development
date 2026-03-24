// ============================================================
// Login Screen
// Handles: Cognito username/password + MFA verification
// On supported iOS devices: offers biometric (Face ID) login
// ============================================================

import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  StyleSheet,
  Alert,
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
} from "react-native";
import { useState } from "react";
import * as LocalAuthentication from "expo-local-authentication";
import { useRouter } from "expo-router";
import { useAuth } from "../../src/context/AuthContext";

export default function LoginScreen() {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [mfaCode, setMfaCode] = useState("");
  const [step, setStep] = useState<"credentials" | "mfa">("credentials");
  const [isLoading, setIsLoading] = useState(false);
  const { login, loginWithBiometric } = useAuth();
  const router = useRouter();

  // ── Biometric Login ────────────────────────────────────────
  async function handleBiometricLogin() {
    const hasHardware = await LocalAuthentication.hasHardwareAsync();
    const isEnrolled = await LocalAuthentication.isEnrolledAsync();

    if (!hasHardware || !isEnrolled) {
      Alert.alert("Biometric login not available", "Use your email and password instead.");
      return;
    }

    const result = await LocalAuthentication.authenticateAsync({
      promptMessage: "Log in to Mobile EMR",
      fallbackLabel: "Use password",
    });

    if (result.success) {
      try {
        setIsLoading(true);
        await loginWithBiometric();
        router.replace("/(app)");
      } catch (err) {
        Alert.alert("Login failed", "Please sign in with your email and password.");
      } finally {
        setIsLoading(false);
      }
    }
  }

  // ── Email/Password Login ───────────────────────────────────
  async function handleCredentialSubmit() {
    if (!email.trim() || !password) {
      Alert.alert("Required", "Please enter your email and password.");
      return;
    }
    setIsLoading(true);
    try {
      const needsMfa = await login(email.trim(), password);
      if (needsMfa) {
        setStep("mfa");
      } else {
        router.replace("/(app)");
      }
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : "Login failed";
      Alert.alert("Login error", message);
    } finally {
      setIsLoading(false);
    }
  }

  // ── MFA Code Submit ───────────────────────────────────────
  async function handleMfaSubmit() {
    if (mfaCode.length !== 6) {
      Alert.alert("Invalid code", "Enter the 6-digit code from your authenticator app.");
      return;
    }
    setIsLoading(true);
    try {
      await login(email, password, mfaCode);
      router.replace("/(app)");
    } catch {
      Alert.alert("Invalid code", "The code is incorrect or has expired. Try again.");
    } finally {
      setIsLoading(false);
    }
  }

  return (
    <KeyboardAvoidingView
      style={styles.container}
      behavior={Platform.OS === "ios" ? "padding" : "height"}
    >
      <View style={styles.inner}>
        {/* Logo / Header */}
        <View style={styles.header}>
          <Text style={styles.appName}>Mobile EMR</Text>
          <Text style={styles.tagline}>HIPAA-Secure Provider App</Text>
        </View>

        {step === "credentials" ? (
          <>
            {/* Email */}
            <TextInput
              style={styles.input}
              placeholder="Email address"
              placeholderTextColor="#9ca3af"
              value={email}
              onChangeText={setEmail}
              keyboardType="email-address"
              autoCapitalize="none"
              autoCorrect={false}
              textContentType="emailAddress"
              autoComplete="email"
            />

            {/* Password */}
            <TextInput
              style={styles.input}
              placeholder="Password"
              placeholderTextColor="#9ca3af"
              value={password}
              onChangeText={setPassword}
              secureTextEntry
              textContentType="password"
              autoComplete="password"
            />

            {/* Sign In Button */}
            <TouchableOpacity
              style={styles.primaryButton}
              onPress={handleCredentialSubmit}
              disabled={isLoading}
            >
              {isLoading ? (
                <ActivityIndicator color="#fff" />
              ) : (
                <Text style={styles.primaryButtonText}>Sign In</Text>
              )}
            </TouchableOpacity>

            {/* Biometric Button */}
            <TouchableOpacity
              style={styles.biometricButton}
              onPress={handleBiometricLogin}
              disabled={isLoading}
            >
              <Text style={styles.biometricButtonText}>
                Sign in with Face ID
              </Text>
            </TouchableOpacity>
          </>
        ) : (
          <>
            {/* MFA Step */}
            <Text style={styles.mfaLabel}>
              Enter the 6-digit code from your authenticator app
            </Text>
            <TextInput
              style={[styles.input, styles.mfaInput]}
              placeholder="000000"
              placeholderTextColor="#9ca3af"
              value={mfaCode}
              onChangeText={setMfaCode}
              keyboardType="number-pad"
              maxLength={6}
              autoFocus
            />
            <TouchableOpacity
              style={styles.primaryButton}
              onPress={handleMfaSubmit}
              disabled={isLoading}
            >
              {isLoading ? (
                <ActivityIndicator color="#fff" />
              ) : (
                <Text style={styles.primaryButtonText}>Verify</Text>
              )}
            </TouchableOpacity>
            <TouchableOpacity onPress={() => setStep("credentials")}>
              <Text style={styles.backLink}>← Back to login</Text>
            </TouchableOpacity>
          </>
        )}

        <Text style={styles.securityNote}>
          🔒 All data is HIPAA-encrypted end-to-end
        </Text>
      </View>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: "#f9fafb",
  },
  inner: {
    flex: 1,
    justifyContent: "center",
    paddingHorizontal: 28,
    paddingBottom: 40,
  },
  header: {
    alignItems: "center",
    marginBottom: 40,
  },
  appName: {
    fontSize: 32,
    fontWeight: "700",
    color: "#1a56db",
    letterSpacing: -0.5,
  },
  tagline: {
    fontSize: 14,
    color: "#6b7280",
    marginTop: 4,
  },
  input: {
    height: 52,
    borderWidth: 1.5,
    borderColor: "#e5e7eb",
    borderRadius: 12,
    paddingHorizontal: 16,
    fontSize: 16,
    color: "#111827",
    backgroundColor: "#fff",
    marginBottom: 14,
  },
  mfaInput: {
    textAlign: "center",
    fontSize: 28,
    letterSpacing: 12,
    fontWeight: "600",
  },
  mfaLabel: {
    textAlign: "center",
    color: "#374151",
    fontSize: 15,
    marginBottom: 20,
    lineHeight: 22,
  },
  primaryButton: {
    height: 52,
    backgroundColor: "#1a56db",
    borderRadius: 12,
    alignItems: "center",
    justifyContent: "center",
    marginTop: 4,
    marginBottom: 12,
  },
  primaryButtonText: {
    color: "#fff",
    fontSize: 16,
    fontWeight: "600",
  },
  biometricButton: {
    height: 52,
    borderWidth: 1.5,
    borderColor: "#1a56db",
    borderRadius: 12,
    alignItems: "center",
    justifyContent: "center",
  },
  biometricButtonText: {
    color: "#1a56db",
    fontSize: 15,
    fontWeight: "600",
  },
  backLink: {
    textAlign: "center",
    color: "#6b7280",
    marginTop: 16,
    fontSize: 14,
  },
  securityNote: {
    textAlign: "center",
    color: "#9ca3af",
    fontSize: 12,
    marginTop: 32,
  },
});
