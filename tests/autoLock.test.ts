// Locking a device after 3 hours without use, and an admin's choice to stay logged in.
import { beforeEach, describe, expect, it } from "vitest";
import { IDLE_MS, forgetUnlock, idleTooLong, rememberUnlock, staysLoggedIn } from "../src/lib/autoLock";

beforeEach(() => {
  const m = new Map<string, string>();
  (globalThis as { localStorage?: unknown }).localStorage = {
    getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k),
  };
});

describe("auto-lock", () => {
  it("waits 3 hours from the last use, and starts the clock on a device it has never seen", () => {
    const now = Date.UTC(2026, 11, 5, 18);
    expect(idleTooLong(now - IDLE_MS + 60_000, now)).toBe(false);
    expect(idleTooLong(now - IDLE_MS, now)).toBe(true);
    expect(idleTooLong(null, now)).toBe(false);
    expect(IDLE_MS).toBe(3 * 60 * 60 * 1000);
  });

  it("lets only an admin stay logged in, until the device locks or unlocks as something else", () => {
    rememberUnlock("eupa", "stat", true);
    expect(staysLoggedIn("eupa")).toBe(false);
    rememberUnlock("eupa", "admin", true);
    expect(staysLoggedIn("eupa")).toBe(true);
    rememberUnlock("eupa", "view", false);
    expect(staysLoggedIn("eupa")).toBe(false);
    rememberUnlock("eupa", "admin", true);
    forgetUnlock("eupa");
    expect(staysLoggedIn("eupa")).toBe(false);
  });
});
