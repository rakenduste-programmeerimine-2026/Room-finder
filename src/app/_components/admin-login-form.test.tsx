import { render, screen } from "@testing-library/react";
import { renderToString } from "react-dom/server";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { AdminLoginForm, AdminSignOutButton, LOGIN_MESSAGES } from "./admin-login-form";

const router = { replace: vi.fn(), refresh: vi.fn() };
vi.mock("next/navigation", () => ({ useRouter: () => router }));

beforeEach(() => {
  router.replace.mockReset();
  router.refresh.mockReset();
});

const session = (appMetadata: object, isAnonymous = false) => ({
  data: { session: { user: { is_anonymous: isAnonymous, app_metadata: appMetadata } } },
  error: null,
});

function fakeAuth(result: unknown) {
  return {
    signInWithPassword: vi.fn().mockResolvedValue(result),
    signOut: vi.fn().mockResolvedValue({ error: null }),
  };
}

async function signIn(auth: ReturnType<typeof fakeAuth>, email = "admin-login", password = "pw") {
  const user = userEvent.setup();
  render(<AdminLoginForm auth={auth as never} />);
  if (email) await user.type(screen.getByLabelText("E-post"), email);
  if (password) await user.type(screen.getByLabelText("Parool"), password);
  await user.click(screen.getByRole("button", { name: "Logi sisse" }));
}

describe("AdminLoginForm", () => {
  it("signs an admin in with email and password and opens /admin", async () => {
    const auth = fakeAuth(session({ role: "admin" }));
    await signIn(auth, " admin-login ");
    expect(auth.signInWithPassword).toHaveBeenCalledWith({ email: "admin-login", password: "pw" });
    expect(router.replace).toHaveBeenCalledWith("/admin");
    expect(auth.signOut).not.toHaveBeenCalled();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it.each([
    ["the email", "", "pw"],
    ["the password", "admin-login", ""],
  ])("asks for %s before calling Supabase", async (_, email, password) => {
    const auth = fakeAuth(session({ role: "admin" }));
    await signIn(auth, email, password);
    expect(screen.getByRole("alert")).toHaveTextContent(LOGIN_MESSAGES.missing);
    expect(auth.signInWithPassword).not.toHaveBeenCalled();
  });

  it("says so when the email or password is wrong", async () => {
    const auth = fakeAuth({ data: { session: null }, error: { message: "Invalid login credentials" } });
    await signIn(auth);
    expect(screen.getByRole("alert")).toHaveTextContent(LOGIN_MESSAGES.failed);
    expect(router.replace).not.toHaveBeenCalled();
  });

  it("says so when Supabase cannot be reached", async () => {
    const auth = { signInWithPassword: vi.fn().mockRejectedValue(new Error("offline")), signOut: vi.fn() };
    await signIn(auth as never);
    expect(screen.getByRole("alert")).toHaveTextContent(LOGIN_MESSAGES.failed);
  });

  it.each([
    ["without a role", {}],
    ["with another role", { role: "editor" }],
  ])("signs a user %s out again and refuses", async (_, appMetadata) => {
    const auth = fakeAuth(session(appMetadata));
    await signIn(auth);
    expect(auth.signOut).toHaveBeenCalledOnce();
    expect(screen.getByRole("alert")).toHaveTextContent(LOGIN_MESSAGES.notAdmin);
    expect(router.replace).not.toHaveBeenCalled();
  });
});

describe("AdminLoginForm before hydration (#110)", () => {
  it("posts, so a native submit never puts the email and password in the URL", () => {
    const { container } = render(<AdminLoginForm auth={fakeAuth(null) as never} />);
    expect(container.querySelector("form")?.getAttribute("method")).toBe("post");
  });

  it("keeps the button disabled in the server HTML, before React has hydrated", () => {
    const html = renderToString(<AdminLoginForm auth={fakeAuth(null) as never} />);
    expect(html).toMatch(/<button type="submit" disabled=""/);
    expect(html).toContain('method="post"');
  });

  it("enables the button once React runs the form", () => {
    render(<AdminLoginForm auth={fakeAuth(null) as never} />);
    expect(screen.getByRole("button", { name: "Logi sisse" })).toBeEnabled();
  });
});

describe("AdminSignOutButton", () => {
  it("signs out and goes to the sign-in page", async () => {
    const auth = { signOut: vi.fn().mockResolvedValue({ error: null }) };
    render(<AdminSignOutButton auth={auth} />);
    await userEvent.setup().click(screen.getByRole("button", { name: "Logi välja" }));
    expect(auth.signOut).toHaveBeenCalledOnce();
    expect(router.replace).toHaveBeenCalledWith("/admin/login");
  });
});
