/**
 * Access-token storage (US-01, US-30). Only the short-lived JWT and its expiry are kept, in sessionStorage (cleared when
 * the browser tab closes); passwords and personal data are never stored in the browser.
 */
const TOKEN_KEY = "veya.session.v1";

interface StoredSession {
  accessToken: string;
  expiresAt: number;
}

type Listener = () => void;
const listeners = new Set<Listener>();

function read(): StoredSession | null {
  try {
    const raw = sessionStorage.getItem(TOKEN_KEY);
    if (!raw) return null;
    const session = JSON.parse(raw) as StoredSession;
    if (typeof session.accessToken !== "string" || typeof session.expiresAt !== "number") {
      return null;
    }
    return session;
  } catch {
    return null;
  }
}

export const session = {
  /** The token if present and not expired; an expired token is removed. */
  token(): string | null {
    const current = read();
    if (!current) return null;
    if (current.expiresAt <= Date.now()) {
      session.clear();
      return null;
    }
    return current.accessToken;
  },

  save(accessToken: string, expiresInSeconds: number): void {
    const value: StoredSession = {
      accessToken,
      expiresAt: Date.now() + expiresInSeconds * 1000,
    };
    try {
      sessionStorage.setItem(TOKEN_KEY, JSON.stringify(value));
    } catch {
      // storage unavailable (private mode): the session lasts until reload
    }
    listeners.forEach((listener) => listener());
  },

  clear(): void {
    try {
      sessionStorage.removeItem(TOKEN_KEY);
    } catch {
      // ignore
    }
    listeners.forEach((listener) => listener());
  },

  subscribe(listener: Listener): () => void {
    listeners.add(listener);
    return () => listeners.delete(listener);
  },
};
