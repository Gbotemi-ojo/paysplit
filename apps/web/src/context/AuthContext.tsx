import * as React from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import type { UserProfile } from "@paysplit/shared";
import { apiFetch } from "../lib/api";

interface AuthContextValue {
  user: UserProfile | null;
  isLoading: boolean;
  refetchUser: () => Promise<void>;
  logout: () => Promise<void>;
}

const AuthContext = React.createContext<AuthContextValue | undefined>(undefined);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const queryClient = useQueryClient();
  const { data, isLoading, refetch } = useQuery({
    queryKey: ["auth", "me"],
    queryFn: async () => {
      try {
        const res = await apiFetch<{ user: UserProfile }>("/api/v1/auth/me", {
          skipRefreshRetry: false,
        });
        return res.user;
      } catch {
        return null;
      }
    },
    retry: false,
    staleTime: 30_000,
  });

  const logout = React.useCallback(async () => {
    try {
      await apiFetch("/api/v1/auth/logout", { method: "POST" });
    } finally {
      queryClient.clear();
      await refetch();
    }
  }, [queryClient, refetch]);

  const value = React.useMemo<AuthContextValue>(
    () => ({
      user: data ?? null,
      isLoading,
      refetchUser: async () => {
        await refetch();
      },
      logout,
    }),
    [data, isLoading, logout, refetch],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = React.useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used within AuthProvider");
  return ctx;
}
