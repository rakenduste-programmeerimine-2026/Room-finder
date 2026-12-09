// @vitest-environment node
import { afterEach, describe, expect, it, vi } from "vitest";
import { publicSafeUntil, supabaseSafeUntil } from "./supabase-setting";

const client = (answer: { data: unknown; error: { message: string } | null }) => ({ rpc: vi.fn(async () => answer) }) as never;

describe("the stored warning date (#82)", () => {
  afterEach(() => vi.unstubAllEnvs());

  it("reads the admin's date as a UTC instant", async () => {
    expect(await supabaseSafeUntil(client({ data: "2027-01-04T22:00:00+00:00", error: null })).read()).toBe("2027-01-04T22:00:00Z");
  });

  it("reads null when no date is set", async () => {
    expect(await supabaseSafeUntil(client({ data: null, error: null })).read()).toBeNull();
  });

  it("logs a failed read and answers null, so the 2-month rule applies", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    expect(await supabaseSafeUntil(client({ data: null, error: { message: "boom" } })).read()).toBeNull();
    expect(log).toHaveBeenCalledOnce();
    log.mockRestore();
  });

  it("applies the fallback rule without Supabase settings", async () => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", "");
    expect(await publicSafeUntil().read()).toBeNull();
  });
});
