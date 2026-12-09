import { useEffect, useState } from "react";
import { toast } from "react-toastify";
import { formatTallinnDate, formatTallinnTime, type UtcInstant } from "@/app/_lib/time/tallinn";
import { useBackend } from "@/app/_ports/backend";
import type { RoomSyncState } from "@/app/_ports/ports";
import { helper, secondaryButton } from "./styles";

export type RoomSyncPanelProps = {
  /** Called after a refresh that read the list, so the rooms can be read again. */
  onRefreshed: () => void;
};

const when = (instant: UtcInstant) => `${formatTallinnDate(instant)} ${formatTallinnTime(instant)}`;

/**
 * #55: when the room list was last read from ASIO, and a refresh for everyone, at most once per
 * 24 hours (#54). After a refresh that ran the button stays off while the room group editor is
 * open; the backend also says from when the next one is allowed, and the state read when the
 * editor opens again keeps the button off until then (#94). While the state is not known, the
 * button is on, and a press the backend refuses shows from when it is allowed.
 */
export function RoomSyncPanel({ onRefreshed }: RoomSyncPanelProps) {
  const backend = useBackend();
  const [state, setState] = useState<RoomSyncState | null>(null);
  const [pending, setPending] = useState(false);
  const [refreshed, setRefreshed] = useState(false);
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    let current = true;
    backend.roomSync.state().then(
      (read) => current && read && setState(read),
      () => current && toast.error("Ruumide nimekirja uuendamise aega ei õnnestunud laadida.", { toastId: "room-sync" }),
    );
    return () => {
      current = false;
    };
  }, [backend]);

  const next = state?.nextRefreshAt ?? null;
  const waiting = next !== null && Date.parse(next) > now;

  // Turns the button on again when the next refresh is allowed.
  useEffect(() => {
    if (next === null) return;
    const timer = setTimeout(() => setNow(Date.now()), Math.min(Math.max(Date.parse(next) - Date.now(), 0), 2 ** 31 - 1));
    return () => clearTimeout(timer);
  }, [next]);

  async function refresh() {
    setPending(true);
    try {
      const answer = await backend.roomSync.refresh();
      setState({ lastSyncedAt: answer.lastSyncedAt, nextRefreshAt: answer.nextRefreshAt });
      setNow(Date.now());
      if (answer.refreshed) {
        setRefreshed(true);
        toast.success("Ruumide nimekiri on ASIOst uuesti loetud.");
        onRefreshed();
      }
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Ruumide nimekirja uuendamine ebaõnnestus.", { toastId: "room-sync" });
    } finally {
      setPending(false);
    }
  }

  const status = pending
    ? "Loen ruume ASIOst. See võtab kuni minuti."
    : [
        state === null ? null : state.lastSyncedAt ? `Viimati uuendatud ${when(state.lastSyncedAt)}.` : "Nimekirja pole veel ASIOst loetud.",
        waiting && next ? `Uuesti saab uuendada alates ${when(next)}.` : refreshed ? "Uuesti saab uuendada 24 tunni pärast." : null,
      ]
        .filter(Boolean)
        .join(" ");

  return (
    <div className="flex flex-col gap-2 border-t border-subtle pt-4">
      <p className={helper}>
        Ruumide nimekiri tuleb ASIOst ja uueneb kord kuus. Uuendada saab kõigi kasutajate peale kord 24 tunni jooksul.
      </p>
      <p role="status" className="text-sm">{status}</p>
      <button type="button" className={`${secondaryButton} self-start`} aria-busy={pending}
        disabled={pending || waiting || refreshed} onClick={refresh}>
        {pending ? "Uuendan…" : "Uuenda ruumide nimekirja"}
      </button>
    </div>
  );
}
