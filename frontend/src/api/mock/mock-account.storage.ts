
export interface MockAccount {
  id: string;
  name: string;
  email: string;
  passwordHash: string;
  healthConsent: boolean;
  createdAt: string;
}

const ACCOUNTS_KEY = "veya.mock-accounts.v1";
const CURRENT_ACCOUNT_KEY = "veya.current-account.v1";

function readAccounts(): MockAccount[] {
  try {
    const stored = localStorage.getItem(ACCOUNTS_KEY);
    return stored ? (JSON.parse(stored) as MockAccount[]) : [];
  } catch {
    return [];
  }
}

function writeAccounts(accounts: MockAccount[]): void {
  localStorage.setItem(ACCOUNTS_KEY, JSON.stringify(accounts));
}

async function hashPassword(password: string): Promise<string> {
  const data = new TextEncoder().encode(password);
  const hash = await crypto.subtle.digest("SHA-256", data);

  return Array.from(new Uint8Array(hash))
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
}

export async function registerMockAccount(data: {
  name: string;
  email: string;
  password: string;
  healthConsent: boolean;
}): Promise<MockAccount> {
  const accounts = readAccounts();
  const email = data.email.trim().toLowerCase();

  if (accounts.some((account) => account.email === email)) {
    throw new Error("An account with this email already exists.");
  }

  const account: MockAccount = {
    id: crypto.randomUUID(),
    name: data.name.trim(),
    email,
    passwordHash: await hashPassword(data.password),
    healthConsent: data.healthConsent,
    createdAt: new Date().toISOString(),
  };

  writeAccounts([...accounts, account]);
  localStorage.setItem(CURRENT_ACCOUNT_KEY, account.id);

  return account;
}

export async function loginMockAccount(
  email: string,
  password: string,
): Promise<MockAccount> {
  const normalizedEmail = email.trim().toLowerCase();
  const passwordHash = await hashPassword(password);

  const account = readAccounts().find(
    (item) =>
      item.email === normalizedEmail &&
      item.passwordHash === passwordHash,
  );

  if (!account) {
    throw new Error("Incorrect email or password.");
  }

  localStorage.setItem(CURRENT_ACCOUNT_KEY, account.id);

  return account;
}

export function getCurrentMockAccount(): MockAccount | null {
  const accountId = localStorage.getItem(CURRENT_ACCOUNT_KEY);

  if (!accountId) {
    return null;
  }

  return readAccounts().find((account) => account.id === accountId) ?? null;
}

export function logoutMockAccount(): void {
  localStorage.removeItem(CURRENT_ACCOUNT_KEY);
}
