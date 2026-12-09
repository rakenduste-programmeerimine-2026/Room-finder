import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { NEW_SEARCH_EVENT } from "@/app/_lib/new-search";
import { AppHeader } from "./app-header";

describe("AppHeader", () => {
  it("leads from the logo and title, and from \"Uus otsing\", to an empty search form (#122)", () => {
    render(<AppHeader />);
    const home = screen.getByRole("link", { name: /Ruumileidja/ });
    const newSearch = screen.getByRole("link", { name: "Uus otsing" });
    expect(home).toHaveAttribute("href", "/");
    expect(newSearch).toHaveAttribute("href", "/");

    const heard = vi.fn();
    window.addEventListener(NEW_SEARCH_EVENT, heard);
    fireEvent.click(home);
    fireEvent.click(newSearch);
    window.removeEventListener(NEW_SEARCH_EVENT, heard);
    expect(heard).toHaveBeenCalledTimes(2);
  });
});
