// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// "server-only" throws outside a React Server environment; Vitest is neither.
vi.mock("server-only", () => ({}));

const createClient = vi.fn(() => ({ fake: "client" }));
vi.mock("@supabase/supabase-js", () => ({ createClient }));

const { createAdminClient } = await import("./admin");

const URL = "http://127.0.0.1:54321";
const SECRET = "sb_secret_test";

beforeEach(() => {
  createClient.mockClear();
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", URL);
  vi.stubEnv("SUPABASE_SECRET_KEY", SECRET);
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("createAdminClient", () => {
  it("creates a client with the secret key and no session", () => {
    expect(createAdminClient()).toEqual({ fake: "client" });
    expect(createClient).toHaveBeenCalledWith(URL, SECRET, {
      auth: {
        persistSession: false,
        autoRefreshToken: false,
        detectSessionInUrl: false,
      },
    });
  });

  it.each<[string, string, string | undefined]>([
    ["the secret key is missing", "SUPABASE_SECRET_KEY", undefined],
    ["the secret key is empty", "SUPABASE_SECRET_KEY", ""],
    ["the URL is missing", "NEXT_PUBLIC_SUPABASE_URL", undefined],
  ])("throws a clear error when %s", (_, name, value) => {
    vi.stubEnv(name, value);

    expect(() => createAdminClient()).toThrow(
      /set NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SECRET_KEY/,
    );
    expect(createClient).not.toHaveBeenCalled();
  });

  it.each([
    ["the publishable key", "sb_publishable_abc"],
    ["a legacy JWT key", "eyJhbGciOiJIUzI1NiJ9.e30.x"],
  ])("rejects %s", (_, key) => {
    vi.stubEnv("SUPABASE_SECRET_KEY", key);

    expect(() => createAdminClient()).toThrow(/must be a Supabase secret key/);
    expect(createClient).not.toHaveBeenCalled();
  });

  it("reads the environment when called, not when imported", () => {
    vi.stubEnv("SUPABASE_SECRET_KEY", "sb_secret_later");

    createAdminClient();
    expect(createClient).toHaveBeenCalledWith(URL, "sb_secret_later", expect.anything());
  });
});
