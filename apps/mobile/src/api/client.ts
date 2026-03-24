// ============================================================
// API Client
// Handles all HTTP requests to the backend.
// Automatically attaches auth tokens and handles errors.
// ============================================================

import * as SecureStore from "expo-secure-store";

const API_URL = process.env["EXPO_PUBLIC_API_URL"] ?? "http://localhost:3001";

class ApiClient {
  private async getToken(): Promise<string | null> {
    return SecureStore.getItemAsync("auth_token");
  }

  async get<T>(path: string): Promise<T> {
    return this.request<T>("GET", path);
  }

  async post<T>(path: string, body?: unknown): Promise<T> {
    return this.request<T>("POST", path, body);
  }

  async patch<T>(path: string, body?: unknown): Promise<T> {
    return this.request<T>("PATCH", path, body);
  }

  async delete<T>(path: string): Promise<T> {
    return this.request<T>("DELETE", path);
  }

  private async request<T>(
    method: string,
    path: string,
    body?: unknown
  ): Promise<T> {
    const token = await this.getToken();

    const headers: Record<string, string> = {
      "Content-Type": "application/json",
      "Accept": "application/json",
    };

    if (token) {
      headers["Authorization"] = `Bearer ${token}`;
    }

    const response = await fetch(`${API_URL}${path}`, {
      method,
      headers,
      body: body ? JSON.stringify(body) : undefined,
    });

    if (response.status === 401) {
      // Token expired — clear storage and redirect to login
      await SecureStore.deleteItemAsync("auth_token");
      throw new Error("SESSION_EXPIRED");
    }

    const data = await response.json() as { success: boolean; data?: T; error?: { code: string; message: string } };

    if (!data.success) {
      throw new Error(data.error?.message ?? "Request failed");
    }

    return data.data as T;
  }
}

export const apiClient = new ApiClient();
