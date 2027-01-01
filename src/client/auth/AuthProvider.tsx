import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import { apiRequest, readApi } from "../api/http.js";
import { useTranslation } from "../preferences/PreferencesProvider.js";

export type AccountProfile = {
  id: string;
  playerName: string;
  roles: Array<"player" | "moderator" | "admin">;
  status: "active" | "suspended" | "disabled";
  twoFactorEnabled: boolean;
};

type Credentials = { account: AccountProfile; csrfToken: string; expiresAt: string };
type AuthContextValue = {
  account: AccountProfile | null;
  status: "checking" | "anonymous" | "authenticated" | "error";
  csrfToken: string | null;
  error: string | null;
  signIn(email: string, password: string, totpCode?: string): Promise<void>;
  register(input: {
    inviteToken?: string;
    email: string;
    playerName: string;
    password: string;
  }): Promise<void>;
  signOut(): Promise<void>;
  refreshAccount(): Promise<void>;
};

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const t = useTranslation();
  const [account, setAccount] = useState<AccountProfile | null>(null);
  const [status, setStatus] = useState<AuthContextValue["status"]>("checking");
  const [csrfToken, setCsrfToken] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const refreshAccount = useCallback(async () => {
    try {
      const result = await readApi<{ account: AccountProfile }>("/api/account/me");
      const csrf = await readApi<{ csrfToken: string }>("/api/account/csrf");
      setAccount(result.account);
      setCsrfToken(csrf.csrfToken);
      setStatus("authenticated");
      setError(null);
    } catch (cause) {
      setAccount(null);
      setCsrfToken(null);
      if (
        cause instanceof Error &&
        "status" in cause &&
        (cause as { status: number }).status === 401
      ) {
        setStatus("anonymous");
        setError(null);
      } else {
        setStatus("error");
        setError(t("Sitzungsstatus konnte nicht geladen werden."));
      }
    }
  }, [t]);

  useEffect(() => {
    void refreshAccount();
  }, [refreshAccount]);

  const acceptCredentials = useCallback((credentials: Credentials) => {
    setAccount(credentials.account);
    setCsrfToken(credentials.csrfToken);
    setStatus("authenticated");
    setError(null);
  }, []);

  const signIn = useCallback(
    async (email: string, password: string, totpCode?: string) => {
      const credentials = await apiRequest<Credentials>("/api/auth/login", {
        method: "POST",
        body: { email, password, ...(totpCode ? { totpCode } : {}) },
      });
      acceptCredentials(credentials);
    },
    [acceptCredentials],
  );

  const register = useCallback(
    async (input: {
      inviteToken?: string;
      email: string;
      playerName: string;
      password: string;
    }) => {
      const credentials = await apiRequest<Credentials>("/api/auth/register", {
        method: "POST",
        body: input,
      });
      acceptCredentials(credentials);
    },
    [acceptCredentials],
  );

  const signOut = useCallback(async () => {
    if (!csrfToken) throw new Error(t("Bitte erneut anmelden, um die Sitzung sicher zu beenden."));
    await apiRequest<{ status: string }>("/api/auth/logout", {
      method: "POST",
      csrfToken,
      body: {},
    });
    setAccount(null);
    setCsrfToken(null);
    setStatus("anonymous");
  }, [csrfToken, t]);

  const value = useMemo(
    () => ({ account, status, csrfToken, error, signIn, register, signOut, refreshAccount }),
    [account, status, csrfToken, error, signIn, register, signOut, refreshAccount],
  );
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const value = useContext(AuthContext);
  if (!value) throw new Error("useAuth must be used within AuthProvider");
  return value;
}
