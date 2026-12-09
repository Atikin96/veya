
import type { components } from "../../types/api/veya-api";
import { getCurrentMockAccount } from "./mock-account.storage";

type Plan = components["schemas"]["Plan"];
type FoodEntry = components["schemas"]["FoodEntry"];
type FoodItem = components["schemas"]["FoodItem"];
type RecoveryProposal = components["schemas"]["RecoveryProposal"];
type ActivityEntry = components["schemas"]["ActivityEntry"];

export interface MockDatabase {
  plan: Plan;
  foodEntries: FoodEntry[];
  foods: FoodItem[];
  proposals: RecoveryProposal[];
  activityEntries: ActivityEntry[];
}

const STORAGE_KEY = "veya.mock-api.v1";

function getStorageKey(): string {
  const account = getCurrentMockAccount();

  return account
    ? `${STORAGE_KEY}.${account.id}`
    : STORAGE_KEY;
}

function getToday(): string {
  const now = new Date();

  return [
    now.getFullYear(),
    String(now.getMonth() + 1).padStart(2, "0"),
    String(now.getDate()).padStart(2, "0"),
  ].join("-");
}

const initialFoods: FoodItem[] = [
  {
    foodId: 1,
    name: "Plain yogurt 2%",
    source: "LOCAL",
    kcalPer100g: 73,
    proteinPer100g: 5,
    fatPer100g: 2,
    carbsPer100g: 7,
  },
  {
    foodId: 2,
    name: "Greek yogurt 2%",
    source: "LOCAL",
    kcalPer100g: 73,
    proteinPer100g: 10,
    fatPer100g: 2,
    carbsPer100g: 3.9,
  },
  {
    foodId: 3,
    name: "Banana",
    source: "LOCAL",
    kcalPer100g: 89,
    proteinPer100g: 1.1,
    fatPer100g: 0.3,
    carbsPer100g: 22.8,
  },
  {
    foodId: 4,
    name: "Oatmeal",
    source: "LOCAL",
    kcalPer100g: 68,
    proteinPer100g: 2.4,
    fatPer100g: 1.4,
    carbsPer100g: 12,
  },
  {
    foodId: 5,
    name: "Chicken breast",
    source: "LOCAL",
    kcalPer100g: 165,
    proteinPer100g: 31,
    fatPer100g: 3.6,
    carbsPer100g: 0,
  },
  {
    foodId: 6,
    name: "Cooked rice",
    source: "LOCAL",
    kcalPer100g: 130,
    proteinPer100g: 2.7,
    fatPer100g: 0.3,
    carbsPer100g: 28,
  },
  {
    foodId: 7,
    name: "Salmon",
    source: "LOCAL",
    kcalPer100g: 208,
    proteinPer100g: 20,
    fatPer100g: 13,
    carbsPer100g: 0,
  },
  {
    foodId: 8,
    name: "Apple",
    source: "LOCAL",
    kcalPer100g: 52,
    proteinPer100g: 0.3,
    fatPer100g: 0.2,
    carbsPer100g: 14,
  },
];

function createInitialDatabase(): MockDatabase {
  const now = new Date().toISOString();

  return {
    foods: initialFoods,
    foodEntries: [],
    proposals: [],
    activityEntries: [],
    plan: {
      planId: createMockId(),
      date: getToday(),
      activeVersion: 1,
      changeReason: "INITIAL_PLAN",
      versionCreatedAt: now,
      recoveryRequired: false,
      items: [],
    },
  };
}

export function readMockDatabase(): MockDatabase {
  const key = getStorageKey();
  const stored = localStorage.getItem(key);

  if (!stored) {
    const initial = createInitialDatabase();
    writeMockDatabase(initial);
    return initial;
  }

  try {
    const database = JSON.parse(stored) as MockDatabase;

    if (!database.activityEntries) {
      database.activityEntries = [];
      writeMockDatabase(database);
    }

    return database;
  } catch {
    const initial = createInitialDatabase();
    writeMockDatabase(initial);
    return initial;
  }
}

export function writeMockDatabase(database: MockDatabase): void {
  localStorage.setItem(getStorageKey(), JSON.stringify(database));
}

export function updateMockDatabase(
  updater: (database: MockDatabase) => MockDatabase,
): MockDatabase {
  const updated = updater(readMockDatabase());
  writeMockDatabase(updated);
  return updated;
}

export function resetMockDatabase(): void {
  localStorage.removeItem(getStorageKey());
}

export function createMockId(): string {
  return crypto.randomUUID();
}
