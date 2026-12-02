import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { toast } from "react-toastify";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Admin } from "@/app/_ports/admin";
import { AdminContext } from "@/app/_ports/admin-context";
import { createStubAdmin } from "@/app/_ports/admin-stub";
import { AdminPanel } from "./admin-panel";

vi.mock("react-toastify", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

let admin: Admin;

beforeEach(() => {
  vi.clearAllMocks();
  admin = createStubAdmin();
});

function renderPanel() {
  render(
    <AdminContext value={admin}>
      <AdminPanel />
    </AdminContext>,
  );
  return userEvent.setup();
}

const section = (name: string) => within(screen.getByRole("region", { name }));
const roomRow = (code: string) => screen.getByRole("button", { name: `Salvesta ${code}` }).closest("li") as HTMLElement;

describe("AdminPanel", () => {
  it.each(["Administraatori tööriistad ei ole veel seadistatud.", "Selleks on vaja administraatori õigusi."])(
    "stays closed with the backend's reason: %s",
    async (reason) => {
      admin.access = async () => ({ open: false, reason });
      renderPanel();
      expect(await screen.findByText(reason)).toBeInTheDocument();
      expect(screen.queryByRole("region")).not.toBeInTheDocument();
    },
  );

  it("stays closed when access cannot be checked", async () => {
    admin.access = () => Promise.reject(new Error("võrk"));
    renderPanel();
    expect(await screen.findByText("Ligipääsu ei õnnestunud kontrollida. Laadi leht uuesti.")).toBeInTheDocument();
  });

  it("says so when a section cannot be read, instead of loading for good", async () => {
    admin.eventTypeQueue = () => Promise.reject(new Error("võrk"));
    renderPanel();
    const queue = within(await screen.findByRole("region", { name: "Uued ürituse tüübid" }));
    expect(await queue.findByText("Laadimine ebaõnnestus.")).toBeInTheDocument();
  });

  it("opens the four sections for an admin", async () => {
    renderPanel();
    for (const name of ["Ruumid", "Uued ürituse tüübid", "Järgmise poolaasta hoiatus", "Ruumiklasside reeglid"]) {
      expect(await screen.findByRole("region", { name })).toBeInTheDocument();
    }
  });
});

describe("Rooms", () => {
  it("lists rooms with an unknown capacity first, and finds them by code", async () => {
    const user = renderPanel();
    await screen.findByText(/^Leitud 7 ruumi/);
    const codes = section("Ruumid").getAllByRole("button", { name: /^Salvesta / }).map((b) => b.getAttribute("aria-label"));
    expect(codes).toEqual(["DEMO-302", "DEMO-303", "DEMO-401", "DEMO-101", "DEMO-102", "DEMO-103", "DEMO-301"].map((c) => `Salvesta ${c}`));

    await user.type(section("Ruumid").getByLabelText("Otsi ruumi koodi järgi"), " demo-30");
    expect(section("Ruumid").getByText(/^Leitud 3 ruumi/)).toBeInTheDocument();
  });

  it.each([
    ["0", false],
    ["1", true],
    ["10000", true],
    ["10001", false],
    ["1,5", false],
  ])("takes a capacity of %s: %s", async (text, ok) => {
    const user = renderPanel();
    await screen.findByText(/^Leitud 7 ruumi/);
    const field = within(roomRow("DEMO-302")).getByLabelText("Mahutavus");
    await user.type(field, text);
    expect(field).toHaveAttribute("aria-invalid", String(!ok));
    expect(within(roomRow("DEMO-302")).getByRole("button", { name: "Salvesta DEMO-302" })).toHaveProperty("disabled", !ok);
  });

  it("saves a capacity and an override, then shows the values in force", async () => {
    const setCapacity = vi.spyOn(admin, "setRoomCapacity");
    const setOverrides = vi.spyOn(admin, "setRoomOverrides");
    const user = renderPanel();
    await screen.findByText(/^Leitud 7 ruumi/);
    await user.type(within(roomRow("DEMO-302")).getByLabelText("Mahutavus"), "45");
    await user.selectOptions(within(roomRow("DEMO-302")).getByLabelText("Kasutuspiirangud"), "ei");
    await user.click(screen.getByRole("button", { name: "Salvesta DEMO-302" }));

    expect(setCapacity).toHaveBeenCalledWith("DEMO-302", 45);
    expect(setOverrides).toHaveBeenCalledWith("DEMO-302", { complexity: null, restricted: false });
    expect(toast.success).toHaveBeenCalledWith("Ruum DEMO-302 on salvestatud.");
    expect(await within(roomRow("DEMO-302")).findByText(/45 kohta/)).toBeInTheDocument();
    expect(roomRow("DEMO-302")).not.toHaveTextContent("kehtivad kasutuspiirangud");
    expect(within(roomRow("DEMO-302")).getByLabelText("Mahutavus")).toHaveFocus(); // the row moved down
  });

  it("says that searches leave out a room whose class is not synced", async () => {
    await admin.saveClassRule("ÜLD", { complexity: null, restricted: true, synced: false });
    renderPanel();
    await screen.findByText(/^Leitud 7 ruumi/);
    expect(roomRow("DEMO-401")).toHaveTextContent("otsingus ei kasutata");
    expect(roomRow("DEMO-101")).not.toHaveTextContent("otsingus ei kasutata");
  });

  it("says that ASIO's * stays on a room that has it", async () => {
    renderPanel();
    await screen.findByText(/^Leitud 7 ruumi/);
    expect(within(roomRow("DEMO-303")).getByText("ASIO märgib ruumi tärniga: piirangud jäävad.")).toBeInTheDocument();
    expect(within(roomRow("DEMO-302")).queryByText(/tärniga/)).not.toBeInTheDocument();
  });

  it("shows the backend's message when a save fails, and keeps the input", async () => {
    admin.setRoomCapacity = () => Promise.reject(new Error("Selleks on vaja administraatori õigusi."));
    const user = renderPanel();
    await screen.findByText(/^Leitud 7 ruumi/);
    await user.type(within(roomRow("DEMO-302")).getByLabelText("Mahutavus"), "45");
    await user.click(screen.getByRole("button", { name: "Salvesta DEMO-302" }));
    expect(toast.error).toHaveBeenCalledWith("Selleks on vaja administraatori õigusi.", { autoClose: false });
    expect(within(roomRow("DEMO-302")).getByLabelText("Mahutavus")).toHaveValue("45");
  });
});

describe("Class rules", () => {
  it("saves a changed rule only", async () => {
    const save = vi.spyOn(admin, "saveClassRule");
    const user = renderPanel();
    const rules = within(await screen.findByRole("region", { name: "Ruumiklasside reeglid" }));
    const button = await rules.findByRole("button", { name: "Salvesta klass VÄLIS" });
    expect(button).toBeDisabled();
    await user.click(rules.getByLabelText("VÄLIS: sünkroonitakse"));
    await user.selectOptions(rules.getByLabelText("VÄLIS: broneerimise viis"), "other");
    await user.click(button);
    expect(save).toHaveBeenCalledWith("VÄLIS", { complexity: "other", restricted: true, synced: true });
    expect(toast.success).toHaveBeenCalledWith("Klassi VÄLIS reegel on salvestatud.");
    expect(rules.getByLabelText("VÄLIS: broneerimise viis")).toHaveFocus();
  });
});

describe("Event types", () => {
  it("asks once more before a decision, and Loobu leaves the type waiting", async () => {
    const decide = vi.spyOn(admin, "decideEventType");
    const user = renderPanel();
    await user.click(await screen.findByRole("button", { name: "Kinnita õpituba" }));
    expect(screen.getByText("Kinnitad tüübi „õpituba“: seda hakatakse kõigile soovitama.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Loobu" })).toHaveFocus(); // the safe choice
    await user.keyboard("{Enter}");
    expect(decide).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "Kinnita õpituba" })).toHaveFocus();
  });

  it("rejects a type after the second click, and the queue empties", async () => {
    const decide = vi.spyOn(admin, "decideEventType");
    const user = renderPanel();
    for (const type of ["õpituba", "häkaton"]) {
      await user.click(await screen.findByRole("button", { name: `Lükka tagasi ${type}` }));
      await user.click(screen.getByRole("button", { name: "Jah, lükka tagasi" }));
      expect(decide).toHaveBeenLastCalledWith(type, "rejected");
    }
    expect(await screen.findByText("Järjekord on tühi.")).toBeInTheDocument();
    expect(toast.success).toHaveBeenCalledWith("Tüüp „häkaton“ on tagasi lükatud.");
    expect(screen.getByRole("heading", { name: "Uued ürituse tüübid" })).toHaveFocus();
  });
});

describe("Warning date", () => {
  // 2 December 2026, 12:00 in Tallinn. Only Date is faked, so promises and user events run as usual.
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-02T10:00:00Z"));
  });
  afterEach(() => vi.useRealTimers());

  it.each([
    ["2026-12-02T10:00:00Z", "2026-12-02", false], // today: the backend would not use it
    ["2026-12-02T10:00:00Z", "2026-12-03", true], // tomorrow
    ["2026-12-02T21:59:59Z", "2026-12-03", true], // a second before Tallinn midnight
    ["2026-12-02T22:00:00Z", "2026-12-03", false], // at Tallinn midnight, 3 December is today
  ])("at %s takes %s: %s", async (now, date, ok) => {
    vi.setSystemTime(new Date(now));
    const user = renderPanel();
    const field = await screen.findByLabelText("Hoiatus alates");
    await user.type(field, date);
    expect(field).toHaveAttribute("aria-invalid", String(!ok));
    expect(screen.getByRole("button", { name: "Salvesta kuupäev" })).toHaveProperty("disabled", !ok);
    if (!ok) expect(screen.getByText("Vali päev pärast tänast.")).toBeInTheDocument();
  });

  it("says that a saved date that has come is no longer used", async () => {
    await admin.setWarnFrom("2026-11-30T22:00:00Z");
    renderPanel();
    expect(await screen.findByText("Kuupäev 1. detsember 2026 on möödas: kehtib vaikereegel.")).toBeInTheDocument();
  });

  it.each([
    ["2027-01-15", "2027-01-14T22:00:00Z"], // winter: UTC+2
    ["2027-07-01", "2027-06-30T21:00:00Z"], // summer: UTC+3
    ["2027-03-28", "2027-03-27T22:00:00Z"], // the spring change happens later that night
    ["2027-10-31", "2027-10-30T21:00:00Z"], // the autumn change too
  ])("saves %s as its Tallinn midnight %s", async (date, instant) => {
    const set = vi.spyOn(admin, "setWarnFrom");
    const user = renderPanel();
    const field = await screen.findByLabelText("Hoiatus alates");
    await user.type(field, date);
    await user.click(screen.getByRole("button", { name: "Salvesta kuupäev" }));
    expect(set).toHaveBeenCalledWith(instant);
    expect(await screen.findByText(/^Praegu: hoiatus alates/)).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Järgmise poolaasta hoiatus" })).toHaveFocus();
  });

  it("shows the saved date and clears it", async () => {
    await admin.setWarnFrom("2027-01-14T22:00:00Z");
    const set = vi.spyOn(admin, "setWarnFrom");
    const user = renderPanel();
    expect(await screen.findByText("Praegu: hoiatus alates 15. jaanuar 2027.")).toBeInTheDocument();
    expect(screen.getByLabelText("Hoiatus alates")).toHaveValue("2027-01-15");
    expect(screen.getByRole("button", { name: "Salvesta kuupäev" })).toBeDisabled();
    await user.click(screen.getByRole("button", { name: "Eemalda kuupäev" }));
    expect(set).toHaveBeenCalledWith(null);
    expect(await screen.findByText("Kuupäeva pole: kehtib vaikereegel.")).toBeInTheDocument();
  });

  it("shows an error toast when the date cannot be read", async () => {
    admin.warnFrom = () => Promise.reject(new Error("võrk"));
    renderPanel();
    await screen.findByRole("region", { name: "Järgmise poolaasta hoiatus" });
    await vi.waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith("Hoiatuse kuupäeva ei õnnestunud laadida.", {
        toastId: "Hoiatuse kuupäeva ei õnnestunud laadida.",
        autoClose: false,
      }),
    );
  });
});
