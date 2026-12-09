import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import type { Room } from "@/app/_ports/ports";
import { RankedRoomList, RoomTags } from "./room-list";

const room = (code: string, capacity: number, change: Partial<Room> = {}): Room => ({
  code,
  capacity,
  bookableForTeaching: false,
  aliases: [`${code} nimi`],
  complexity: "google_form",
  eventTypes: [],
  restricted: false,
  active: true,
  asioClass: null,
  note: null,
  ...change,
});
const CATALOG = new Map(
  [room("DEMO-101", 30, { bookableForTeaching: true }), room("DEMO-103", 8), room("DEMO-301", 200), room("DEMO-1", 1),
    room("DEMO-303", 60, { restricted: true }), room("DEMO-401", 20, { active: false })].map(
    (r) => [r.code, r],
  ),
);

function renderList(codes = ["DEMO-101", "DEMO-103", "DEMO-301"], attendees: number | null = null, removable = false) {
  const onMove = vi.fn();
  const onRemove = vi.fn();
  render(
    <RankedRoomList label="Ruumid" codes={codes} catalog={CATALOG} attendees={attendees} onMove={onMove}
      onRemove={removable ? onRemove : undefined} />,
  );
  const rows = () => within(screen.getByRole("list", { name: "Ruumid" })).getAllByRole("listitem");
  return { onMove, onRemove, rows, user: userEvent.setup() };
}

describe("RankedRoomList", () => {
  it("shows each room with its rank, name variants, capacity, teaching use and complexity class", () => {
    const { rows } = renderList();

    expect(rows()[0]).toHaveTextContent("1.DEMO-101DEMO-101 nimi30 kohtaÕppetööGoogle Form");
    expect(rows()[1]).not.toHaveTextContent("Õppetöö");
  });

  it("marks a room smaller than the attendee count, but not one exactly as big", () => {
    const { rows } = renderList(undefined, 30);

    expect(rows()[0]).toHaveTextContent("30 kohta");
    expect(rows()[0]).not.toHaveTextContent("liiga väike");
    expect(rows()[1]).toHaveTextContent("8 kohta · liiga väike");
  });

  it("writes one place in the singular", () => {
    const { rows } = renderList(["DEMO-1"]);
    expect(rows()[0]).toHaveTextContent("1 koht");
  });

  it("marks usage restrictions and a room ASIO no longer lists, and neither on a plain room (#55)", () => {
    const { rows } = renderList(["DEMO-303", "DEMO-401", "DEMO-103"]);
    expect(within(rows()[0]).getByText("kehtivad kasutuspiirangud")).toBeInTheDocument();
    expect(within(rows()[0]).queryByText("pole enam ASIOs")).not.toBeInTheDocument();
    expect(within(rows()[1]).getByText("pole enam ASIOs")).toBeInTheDocument();
    expect(within(rows()[1]).queryByText("kehtivad kasutuspiirangud")).not.toBeInTheDocument();
    expect(within(rows()[2]).queryByText(/kasutuspiirangud|pole enam ASIOs/)).not.toBeInTheDocument();
  });

  it("keeps the code on one line, with the tags under it rather than beside it (#121)", () => {
    const { rows } = renderList(["DEMO-303"]);
    const code = within(rows()[0]).getByText("DEMO-303");
    expect(code).toHaveClass("whitespace-nowrap");
    expect(code.parentElement).toContainElement(within(rows()[0]).getByText("kehtivad kasutuspiirangud"));
  });

  it("names ASIO's class and the building when known, and neither otherwise (#71)", () => {
    render(<RoomTags room={room("A-002", 401, { asioClass: "AUDyle100" })} attendees={null} />);
    expect(screen.getByText("auditoorium üle 100 koha")).toHaveAttribute("title", "ASIO klass AUDyle100");
    expect(screen.getByText("Astra")).toBeInTheDocument();
    cleanup();

    render(<RoomTags room={room("DEMO-101", 30)} attendees={null} />);
    expect(screen.queryByTitle(/^ASIO klass/)).not.toBeInTheDocument();
    expect(screen.queryByText("Astra")).not.toBeInTheDocument();
  });

  it("says when a code is not in the catalogue", () => {
    const { rows } = renderList(["DEMO-999"]);
    expect(rows()[0]).toHaveTextContent("Ruumi ei leitud kataloogist");
  });

  it("moves a room with the arrows and announces its new rank", async () => {
    const { onMove, user } = renderList();

    expect(screen.getByRole("button", { name: "DEMO-101: liiguta üles" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "DEMO-301: liiguta alla" })).toBeDisabled();
    await user.click(screen.getByRole("button", { name: "DEMO-103: liiguta üles" }));

    expect(onMove).toHaveBeenCalledWith(1, 0);
    expect(screen.getByText("DEMO-103 on nüüd 1. kohal.")).toBeInTheDocument();
  });

  it("moves a room dragged onto another row", () => {
    const { onMove, rows } = renderList();

    fireEvent.dragStart(rows()[2]);
    fireEvent.dragOver(rows()[0]);
    fireEvent.drop(rows()[0]);

    expect(onMove).toHaveBeenCalledWith(2, 0);
    expect(screen.getByText("DEMO-301 on nüüd 1. kohal.")).toBeInTheDocument();
  });

  it("ignores a drop on the same row and a drop without a drag", () => {
    const { onMove, rows } = renderList();

    fireEvent.dragStart(rows()[1]);
    fireEvent.drop(rows()[1]);
    fireEvent.drop(rows()[0]);

    expect(onMove).not.toHaveBeenCalled();
  });

  it("offers removing only when allowed", async () => {
    renderList();
    expect(screen.queryByRole("button", { name: /eemalda grupist/ })).not.toBeInTheDocument();
  });

  it("removes a room", async () => {
    const { onRemove, user } = renderList(undefined, null, true);
    await user.click(screen.getByRole("button", { name: "DEMO-103: eemalda grupist" }));

    expect(onRemove).toHaveBeenCalledWith(1);
  });
});
