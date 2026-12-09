import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import { authApi } from "../api/auth.api";
import { toApiError } from "../api/errors";
import { session } from "../api/session";
import type { Account } from "../api/types";

type Status = "loading" | "anonymous" | "authenticated";

interface AuthState {
  status: Status;
  account: Account | null;
  /** Error while restoring a session (e.g. server unreachable); the token is kept for a retry. */
  restoreError: string | null;
  login: (email: string, password: string) => Promise<void>;
  logout: () => void;
  refreshAccount: () => Promise<void>;
  retry: () => void;
}

const AuthContext = createContext<AuthState | null>(null);

/**
 * US-01 / US-30: the signed-in state comes from the server. A stored token is checked with GET /api/v1/me before the
 * application is shown; a missing, expired or rejected token (401) leads to the sign-in screen.
 */
export function AuthProvider({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<Status>(() =>
    session.token() ? "loading" : "anonymous",
  );
  const [account, setAccount] = useState<Account | null>(null);
  const [restoreError, setRestoreError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!session.token()) {
      return;
    }
    let active = true;
    authApi
      .getMe()
      .then((me) => {
        if (!active) return;
        setAccount(me);
        setRestoreError(null);
        setStatus("authenticated");
      })
      .catch((error: unknown) => {
        if (!active) return;
        const apiError = toApiError(error);
        if (apiError.status === 401) {
          session.clear();
          setStatus("anonymous");
        } else {
          setRestoreError(apiError.message);
        }
      });
    return () => {
      active = false;
    };
  }, [attempt]);

  // Any cleared session (logout, 401 from the server, account deletion) signs the user out everywhere in the app.
  useEffect(
    () =>
      session.subscribe(() => {
        if (session.token() === null) {
          setAccount(null);
          setStatus("anonymous");
        }
      }),
    [],
  );

  const login = useCallback(async (email: string, password: string) => {
    await authApi.login({ email, password });
    const me = await authApi.getMe();
    setAccount(me);
    setRestoreError(null);
    setStatus("authenticated");
  }, []);

  const logout = useCallback(() => {
    authApi.logout();
  }, []);

  const refreshAccount = useCallback(async () => {
    setAccount(await authApi.getMe());
  }, []);

  const retry = useCallback(() => {
    setRestoreError(null);
    setStatus(session.token() ? "loading" : "anonymous");
    setAttempt((n) => n + 1);
  }, []);

  const value = useMemo(
    () => ({ status, account, restoreError, login, logout, refreshAccount, retry }),
    [status, account, restoreError, login, logout, refreshAccount, retry],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

// eslint-disable-next-line react-refresh/only-export-components
export function useAuth(): AuthState {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error("useAuth must be used inside AuthProvider");
  }
  return context;
}
