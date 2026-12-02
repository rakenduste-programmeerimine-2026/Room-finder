import { useEffect, useId, useState } from "react";
import { toast } from "react-toastify";
import { courseQuery, MAX_COURSES } from "@/app/_lib/curricula";
import { count } from "@/app/_lib/format";
import { useBackend } from "@/app/_ports/backend";
import type { Course } from "@/app/_ports/ports";
import { error, field, ghostButton, helper, label } from "./styles";

export type CourseSearchProps = {
  /** The curriculum's name, for the field's label. */
  curriculum: string;
  /** The courses already chosen for it, in the order they were added. */
  chosen: Course[];
  onAdd: (course: Course) => void;
};

/** How long typing must pause before ASIO is asked (#48 Unconfirmed decisions). */
export const COURSE_SEARCH_DELAY_MS = 400;

type Found = { state: "idle" } | { state: "searching" } | { state: "found"; courses: Course[] } | { state: "failed" };

/**
 * #79: finds courses by code or name with ASIO's course search, as ASIO has no list of a group's
 * courses (#48 Decisions: "Typed course search"). Asks 400 ms after typing stops; an answer to an
 * older text is ignored (docs/automata/course-search.md).
 */
export function CourseSearch({ curriculum, chosen, onAdd }: CourseSearchProps) {
  const backend = useBackend();
  const id = useId();
  const [text, setText] = useState("");
  const [found, setFound] = useState<Found>({ state: "idle" });
  const query = courseQuery(text);
  const ask = query.ok ? query.text : null;

  useEffect(() => {
    if (ask === null) return;
    let live = true; // false once the text changes or the search closes: a later answer is ignored
    const timer = setTimeout(() => {
      setFound({ state: "searching" });
      backend.curricula.searchCourses(ask).then(
        (courses) => live && setFound({ state: "found", courses }),
        (e: unknown) => {
          if (!live) return;
          setFound({ state: "failed" });
          toast.error(e instanceof Error ? e.message : "Ainete otsing ebaõnnestus.", { toastId: "course-search" });
        },
      );
    }, COURSE_SEARCH_DELAY_MS);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [backend, ask]);

  const shown = query.ok ? found : { state: "idle" as const };
  const full = chosen.length >= MAX_COURSES;
  const message = !query.ok && query.reason === "too_long"
    ? "Otsing on liiga pikk (kuni 64 märki)."
    : full
      ? `Õppekavale saab valida kuni ${MAX_COURSES} ainet.`
      : `${query.ok ? "" : "Sisesta vähemalt 3 märki. "}Otsing on kogu ASIOst, vali ained, mida see rühm õpib.`;

  return (
    <div className="flex flex-col gap-2">
      <label htmlFor={`${id}-q`} className={label}>Otsi ainet koodi või nime järgi</label>
      <input id={`${id}-q`} type="search" autoComplete="off" value={text} className={field}
        aria-label={`${curriculum}: otsi ainet koodi või nime järgi`} aria-describedby={`${id}-message`}
        aria-invalid={!query.ok && query.reason === "too_long"} onChange={(e) => setText(e.target.value)} />
      <p id={`${id}-message`} className={!query.ok && query.reason === "too_long" ? error : helper}>{message}</p>
      <p role="status" className="sr-only">
        {shown.state === "searching" ? "Otsin aineid" : shown.state === "found" ? `Leitud ${count(shown.courses.length, "aine", "ainet")}` : ""}
      </p>
      {shown.state === "searching" && <p className={helper}>Otsin…</p>}
      {shown.state === "found" && shown.courses.length === 0 && <p className={helper}>Ühtegi ainet ei leitud.</p>}
      {shown.state === "found" && shown.courses.length > 0 && (
        <ul aria-label={`Leitud ained: ${curriculum}`} className="flex flex-col">
          {shown.courses.map((course) => {
            const added = chosen.some((c) => c.code === course.code);
            return (
              <li key={course.code} className="flex items-center gap-2 border-b border-subtle py-1 text-sm">
                <span className="min-w-0 flex-1">{course.code} {course.name}</span>
                <button type="button" className={ghostButton} disabled={added || full}
                  aria-label={added ? `${course.code} on lisatud` : `Lisa ${course.code}`} onClick={() => onAdd(course)}>
                  {added ? "Lisatud" : "Lisa"}
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
