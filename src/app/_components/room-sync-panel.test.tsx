import { act, fireEvent, render, screen } from "@testing-library/react";
import { toast } from "react-toastify";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { BackendContext } from "@/app/_ports/backend";
import type { Backend, RoomSyncState } from "@/app/_ports/ports";
import { createStubBackend } from "@/app/_ports/stubs";
import { RoomSyncPanel } from "./room-sync-panel";

vi.mock("react-toastify", () => ({ toast: { error: vi.fn(), success: vi.fn() } }));

const NOW = Date.parse("2026-12-02T10:00:00Z");
let backend: Backend;

beforeEach(() => {
  vi.useFakeTimers({ now: NOW, toFake: ["Date", "setTimeout", "clearTimeout"] });
  vi.mocked(toast.error).mockClear();
  vi.mocked(toast.success).mockClear();
  backend = createStubBackend();
});
afterEach(() => vi.useRealTimers());

function renderPanel(state: RoomSyncState | null) {
  backend.roomSync.state = async () => state;
  const onRefreshed = vi.fn();
  render(
    <BackendContext value={backend}>
      <RoomSyncPanel onRefreshed={onRefreshed} />
    </BackendContext>,
  );
  return { onRefreshed };
}

const button = () => screen.getByRole("button", { name: /Uuenda/ });
const status = () => screen.getByRole("status");
const settle = () => act(async () => {});
const press = () => act(async () => fireEvent.click(button()));

describe("RoomSyncPanel", () => {
  it("shows the last sync in Tallinn time and allows a refresh when the next one is due", async () => {
    renderPanel({ lastSyncedAt: "2026-11-30T06:00:00Z", nextRefreshAt: null });
    await settle();

    expect(status()).toHaveTextContent("Viimati uuendatud 30. november 2026 08:00.");
    expect(button()).toBeEnabled();
  });

  it("says nothing about the last sync while it is not known (the sync is not configured)", async () => {
    renderPanel(null);
    await settle();

    expect(status()).toHaveTextContent(/^$/);
    expect(button()).toBeEnabled();
  });

  it("shows a summer time sync after Tallinn midnight on the next date", async () => {
    renderPanel({ lastSyncedAt: "2026-07-01T21:30:00Z", nextRefreshAt: null });
    await settle();
    expect(status()).toHaveTextContent("Viimati uuendatud 2. juuli 2026 00:30.");
  });

  it("shows an error toast when the state cannot be read, and keeps the button on", async () => {
    backend.roomSync.state = () => Promise.reject(new Error("võrk"));
    render(
      <BackendContext value={backend}>
        <RoomSyncPanel onRefreshed={() => {}} />
      </BackendContext>,
    );
    await settle();
    expect(toast.error).toHaveBeenCalledWith("Ruumide nimekirja uuendamise aega ei õnnestunud laadida.", { toastId: "room-sync" });
    expect(button()).toBeEnabled();
  });

  it("says when the list was never read", async () => {
    renderPanel({ lastSyncedAt: null, nextRefreshAt: null });
    await settle();
    expect(status()).toHaveTextContent("Nimekirja pole veel ASIOst loetud.");
  });

  it("keeps the button off until the next refresh is allowed, the boundary included", async () => {
    renderPanel({ lastSyncedAt: "2026-12-02T09:00:00Z", nextRefreshAt: "2026-12-02T10:00:01Z" });
    await settle();
    expect(status()).toHaveTextContent("Uuesti saab uuendada alates 2. detsember 2026 12:00.");
    expect(button()).toBeDisabled();

    await act(() => vi.advanceTimersByTimeAsync(999));
    expect(button()).toBeDisabled();
    await act(() => vi.advanceTimersByTimeAsync(1));
    expect(button()).toBeEnabled();
  });

  it("refreshes, says it is busy meanwhile, reads the rooms again and stays off", async () => {
    let answer: (value: RoomSyncState & { refreshed: boolean }) => void = () => {};
    backend.roomSync.refresh = () => new Promise((resolve) => (answer = resolve));
    const { onRefreshed } = renderPanel({ lastSyncedAt: "2026-11-30T06:00:00Z", nextRefreshAt: null });
    await settle();

    await press();
    expect(button()).toHaveTextContent("Uuendan…");
    expect(button()).toHaveAttribute("aria-busy", "true");
    expect(status()).toHaveTextContent("Loen ruume ASIOst. See võtab kuni minuti.");

    // As the backend answers since #94: the stored sync time and 24 h after the attempt.
    await act(async () => answer({ refreshed: true, lastSyncedAt: "2026-12-02T10:00:40Z", nextRefreshAt: "2026-12-03T10:00:00Z" }));
    expect(onRefreshed).toHaveBeenCalledTimes(1);
    expect(toast.success).toHaveBeenCalledWith("Ruumide nimekiri on ASIOst uuesti loetud.");
    expect(status()).toHaveTextContent(
      "Viimati uuendatud 2. detsember 2026 12:00. Uuesti saab uuendada alates 3. detsember 2026 12:00.",
    );
    expect(button()).toBeDisabled();
  });

  it("keeps the button off after a refresh even if the backend gives no next time", async () => {
    backend.roomSync.refresh = async () => ({ refreshed: true, lastSyncedAt: "2026-12-02T10:00:00Z", nextRefreshAt: null });
    renderPanel({ lastSyncedAt: "2026-11-30T06:00:00Z", nextRefreshAt: null });
    await settle();
    await press();
    expect(status()).toHaveTextContent("Viimati uuendatud 2. detsember 2026 12:00. Uuesti saab uuendada 24 tunni pärast.");
    expect(button()).toBeDisabled();
  });

  it("explains a refused refresh without reading the rooms again", async () => {
    backend.roomSync.refresh = async () => ({
      refreshed: false,
      lastSyncedAt: "2026-12-02T08:00:00Z",
      nextRefreshAt: "2026-12-03T08:00:00Z",
    });
    const { onRefreshed } = renderPanel(null);
    await settle();
    await press();

    expect(onRefreshed).not.toHaveBeenCalled();
    expect(status()).toHaveTextContent(
      "Viimati uuendatud 2. detsember 2026 10:00. Uuesti saab uuendada alates 3. detsember 2026 10:00.",
    );
    expect(button()).toBeDisabled();
  });

  it("shows the backend's message in an error toast and allows another try", async () => {
    backend.roomSync.refresh = () => Promise.reject(new Error("Ruumide nimekirja uuendamine ei ole veel seadistatud."));
    const { onRefreshed } = renderPanel(null);
    await settle();
    await press();

    expect(toast.error).toHaveBeenCalledWith("Ruumide nimekirja uuendamine ei ole veel seadistatud.", { toastId: "room-sync" });
    expect(onRefreshed).not.toHaveBeenCalled();
    expect(button()).toBeEnabled();
  });
});
