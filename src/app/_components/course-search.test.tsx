import { act, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { toast } from "react-toastify";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MAX_COURSES } from "@/app/_lib/curricula";
import { BackendContext } from "@/app/_ports/backend";
import type { Backend, Course } from "@/app/_ports/ports";
import { createStubBackend } from "@/app/_ports/stubs";
import { COURSE_SEARCH_DELAY_MS, CourseSearch } from "./course-search";

vi.mock("react-toastify", () => ({ toast: { error: vi.fn() } }));

let backend: Backend;
beforeEach(() => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  vi.mocked(toast.error).mockClear();
  backend = createStubBackend();
});
afterEach(() => vi.useRealTimers());

const later = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));

function Harness({ initial = [] as Course[] }) {
  const [chosen, setChosen] = useState(initial);
  return (
    <>
      <CourseSearch curriculum="Demo informaatika" chosen={chosen} onAdd={(c) => setChosen([...chosen, c])} />
      <output data-testid="chosen">{chosen.map((c) => c.code).join(",")}</output>
    </>
  );
}

function renderSearch(initial: Course[] = []) {
  render(
    <BackendContext value={backend}>
      <Harness initial={initial} />
    </BackendContext>,
  );
}

const box = () => screen.getByRole("searchbox", { name: "Demo informaatika: otsi ainet koodi või nime järgi" });
const type = (text: string) => fireEvent.change(box(), { target: { value: text } });

describe("CourseSearch", () => {
  it("asks nothing below 3 characters, and asks 400 ms after typing stops", async () => {
    const searchCourses = vi.spyOn(backend.curricula, "searchCourses");
    renderSearch();
    type("st");
    await later(1000);
    expect(searchCourses).not.toHaveBeenCalled();
    expect(box()).toHaveAccessibleDescription(/^Sisesta vähemalt 3 märki\./);

    type("sta");
    await later(COURSE_SEARCH_DELAY_MS - 1);
    expect(searchCourses).not.toHaveBeenCalled();
    await later(1);
    expect(searchCourses).toHaveBeenCalledExactlyOnceWith("sta");
  });

  it("collapses spaces, asks with 64 characters and refuses 65", async () => {
    const searchCourses = vi.spyOn(backend.curricula, "searchCourses");
    renderSearch();
    type("  Demo   sta ");
    await later(COURSE_SEARCH_DELAY_MS);
    expect(searchCourses).toHaveBeenLastCalledWith("Demo sta");

    type("x".repeat(65));
    await later(COURSE_SEARCH_DELAY_MS);
    expect(searchCourses).toHaveBeenCalledTimes(1);
    expect(box()).toHaveAttribute("aria-invalid", "true");
    expect(box()).toHaveAccessibleDescription("Otsing on liiga pikk (kuni 64 märki).");

    type("x".repeat(64));
    await later(COURSE_SEARCH_DELAY_MS);
    expect(searchCourses).toHaveBeenLastCalledWith("x".repeat(64));
  });

  it("ignores the answer to an older text", async () => {
    let answerOld: (courses: Course[]) => void = () => {};
    backend.curricula.searchCourses = vi
      .fn()
      .mockReturnValueOnce(new Promise<Course[]>((resolve) => (answerOld = resolve)))
      .mockResolvedValueOnce([{ code: "NEW.1", name: "Uus" }]);
    renderSearch();
    type("vana");
    await later(COURSE_SEARCH_DELAY_MS);
    type("vanem");
    await later(COURSE_SEARCH_DELAY_MS);
    expect(screen.getByText("NEW.1 Uus")).toBeInTheDocument();

    await act(async () => answerOld([{ code: "OLD.1", name: "Vana" }]));
    expect(screen.queryByText("OLD.1 Vana")).not.toBeInTheDocument();
    expect(screen.getByText("NEW.1 Uus")).toBeInTheDocument();
  });

  it("adds a found course once, and says when nothing is found", async () => {
    renderSearch();
    type("statistika");
    await later(COURSE_SEARCH_DELAY_MS);
    expect(screen.getByText("Leitud 1 aine")).toBeInTheDocument();
    expect(box()).toHaveAccessibleDescription("Otsing on kogu ASIOst, vali ained, mida see rühm õpib.");
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Lisa DEMOINF.203" })));

    expect(screen.getByTestId("chosen")).toHaveTextContent("DEMOINF.203");
    expect(screen.getByRole("button", { name: "DEMOINF.203 on lisatud" })).toBeDisabled();

    type("zzzz");
    await later(COURSE_SEARCH_DELAY_MS);
    expect(screen.getByText("Ühtegi ainet ei leitud.")).toBeInTheDocument();
  });

  it("ignores an answer that comes after the search was closed", async () => {
    let answer: (courses: Course[]) => void = () => {};
    backend.curricula.searchCourses = () => new Promise<Course[]>((resolve) => (answer = resolve));
    const { unmount } = render(
      <BackendContext value={backend}>
        <CourseSearch curriculum="Demo informaatika" chosen={[]} onAdd={() => {}} />
      </BackendContext>,
    );
    type("statistika");
    await later(COURSE_SEARCH_DELAY_MS);
    unmount();
    await act(async () => answer([]));
    backend.curricula.searchCourses = () => Promise.reject(new Error("hiline viga"));
    expect(toast.error).not.toHaveBeenCalled();
  });

  it("shows the backend's message in an error toast", async () => {
    backend.curricula.searchCourses = () => Promise.reject(new Error("Ainete otsing ASIO-s ei õnnestunud. Proovi hiljem uuesti."));
    renderSearch();
    type("statistika");
    await later(COURSE_SEARCH_DELAY_MS);

    expect(toast.error).toHaveBeenCalledWith("Ainete otsing ASIO-s ei õnnestunud. Proovi hiljem uuesti.", {
      toastId: "course-search",
    });
  });

  it("adds no course beyond the limit", async () => {
    const full = Array.from({ length: MAX_COURSES }, (_, i) => ({ code: `X.${i}`, name: `Aine ${i}` }));
    renderSearch(full);
    type("statistika");
    await later(COURSE_SEARCH_DELAY_MS);

    expect(screen.getByRole("button", { name: "Lisa DEMOINF.203" })).toBeDisabled();
    expect(box()).toHaveAccessibleDescription(`Õppekavale saab valida kuni ${MAX_COURSES} ainet.`);
  });
});
