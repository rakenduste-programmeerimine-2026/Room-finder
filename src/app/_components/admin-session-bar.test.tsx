import { render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { AdminSessionBar } from "./admin-session-bar";

const calls: string[] = [];
const env = { present: true };
let claims: object | null = null;

vi.mock("next/server", () => ({ connection: vi.fn(async () => void calls.push("connection")) }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ replace: vi.fn(), refresh: vi.fn() }) }));
vi.mock("@/lib/supabase/env", () => ({ hasSupabaseEnv: () => env.present }));
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => {
    calls.push("createClient");
    return { auth: { getClaims: async () => ({ data: claims ? { claims } : null }) } };
  },
}));

beforeEach(() => {
  calls.length = 0;
  env.present = true;
  claims = null;
});

const admin = { is_anonymous: false, email: "admin-bar", app_metadata: { role: "admin" } };

describe("AdminSessionBar (#111)", () => {
  it("waits for the request before it reads the session and the time", async () => {
    claims = admin;
    render(await AdminSessionBar());
    expect(calls).toEqual(["connection", "createClient"]);
    expect(screen.getByText(/Sisse logitud administraatorina · admin-bar/)).toBeInTheDocument();
  });

  it("waits for the request even without Supabase settings", async () => {
    env.present = false;
    expect(await AdminSessionBar()).toBeNull();
    expect(calls).toEqual(["connection"]);
  });

  it("shows nothing to a user who is not an admin", async () => {
    claims = { ...admin, app_metadata: {} };
    expect(await AdminSessionBar()).toBeNull();
  });
});
