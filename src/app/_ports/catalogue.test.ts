// @vitest-environment node
import { describe, expect, it, vi } from "vitest";
import { createEventTypesAdapter, createRoomsAdapter } from "./catalogue";

function fakeClient(options: { session?: boolean; rooms?: unknown[]; popularity?: unknown[]; error?: string } = {}) {
  const signIn = vi.fn(async () => ({ data: { user: { id: "u1" } }, error: null }));
  const error = options.error ? { message: options.error } : null;
  const read: string[] = [];
  const client = {
    auth: {
      getClaims: async () => ({ data: options.session ? { claims: { sub: "u1" } } : null }),
      signInAnonymously: signIn,
    },
    from: (table: string) => {
      read.push(table);
      return { select: async () => ({ data: error ? null : (options.rooms ?? []), error }) };
    },
    rpc: async () => ({ data: error ? null : (options.popularity ?? []), error }),
  };
  return { client: () => client as never, signIn, read };
}

describe("Rooms adapter", () => {
  it("maps every room to the UI's terms", async () => {
    const row = {
      code: "DEMO-101",
      capacity: 30,
      bookable_for_teaching: true,
      aliases: ["Demo 101"],
      complexity: "google_form",
      event_types: ["loeng"],
      restricted: true,
      active: false,
      asio_class: "NOU",
    };
    const { client } = fakeClient({ session: true, rooms: [row] });
    expect(await createRoomsAdapter(client).list()).toEqual([
      {
        code: "DEMO-101",
        capacity: 30,
        bookableForTeaching: true,
        aliases: ["Demo 101"],
        complexity: "google_form",
        eventTypes: ["loeng"],
        restricted: true,
        active: false,
        asioClass: "NOU",
        note: null, // PLACEHOLDER(#100)
      },
    ]);
  });

  it("reads the effective values, so admins' rules and overrides apply (#69)", async () => {
    const { client, read } = fakeClient({ session: true });
    await createRoomsAdapter(client).list();
    expect(read).toEqual(["rooms_effective"]);
  });

  it("gives a browser without a session its anonymous session before reading (#40: cookie session on page load)", async () => {
    const { client, signIn } = fakeClient({ session: false });
    await createRoomsAdapter(client).list();
    expect(signIn).toHaveBeenCalledTimes(1);
  });

  it("reuses an existing session", async () => {
    const { client, signIn } = fakeClient({ session: true });
    await createRoomsAdapter(client).list();
    expect(signIn).not.toHaveBeenCalled();
  });

  it("rejects with an Estonian message when the read fails", async () => {
    const { client } = fakeClient({ session: true, error: "permission denied" });
    await expect(createRoomsAdapter(client).list()).rejects.toThrow("Ruumide lugemine ebaõnnestus: permission denied");
  });
});

describe("EventTypes adapter", () => {
  it("keeps the database's popularity order and maps the fields", async () => {
    const { client } = fakeClient({ session: true, popularity: [{ event_type: "koosolek", use_count: 5 }, { event_type: "loeng", use_count: 0 }] });
    expect(await createEventTypesAdapter(client).popular()).toEqual([
      { eventType: "koosolek", useCount: 5 },
      { eventType: "loeng", useCount: 0 },
    ]);
  });

  it("signs in first and rejects with an Estonian message on failure", async () => {
    const { client, signIn } = fakeClient({ session: false, error: "boom" });
    await expect(createEventTypesAdapter(client).popular()).rejects.toThrow("Ürituse tüüpide lugemine ebaõnnestus: boom");
    expect(signIn).toHaveBeenCalledTimes(1);
  });
});
