/**
 * What `searches.error` says to the user: short Estonian text, no internals
 * (#23 Decisions: "Estonian text"). Details go only to the server log.
 */
import { AsioError } from "@/lib/asio/types";
import { MatchError } from "@/lib/matching/types";
import { SearchError } from "./search";

/** The database allows up to 1000 characters (data model 4.3). */
export const MAX_ERROR_LENGTH = 1000;

const TOO_MANY_TIMES = "Võimalikke aegu on liiga palju. Vali vähem päevi või lühemad ajavahemikud.";
const OUT_OF_TIME = "Otsingu aeg sai otsa. Vali vähem päevi, ruume või õppekavu ja proovi uuesti.";
const TRY_AGAIN = "Otsing ebaõnnestus ootamatu vea tõttu. Proovi uuesti.";

function message(error: unknown): string {
  if (error instanceof SearchError) {
    const list = error.details.join(", ");
    switch (error.code) {
      case "budget_too_small":
        return "Otsing vajaks ASIOst liiga palju andmeid. Vali vähem õppekavu või lühem ajavahemik.";
      case "unstable":
        return "ASIO andmed muutusid tulemuse kontrollimise ajal. Proovi mõne hetke pärast uuesti.";
      case "rooms_not_in_asio":
        return `Neid ruume ASIOs ei ole: ${list}. Eemalda need ruumide grupist.`;
      case "rooms_not_in_catalogue":
        return `Neid ruume ruumide nimekirjas ei ole: ${list}. Eemalda need ruumide grupist.`;
      case "rooms_inactive":
        return `Ükski valitud ruum ei ole enam kasutusel: ${list}. Vali ruumide grupist teised ruumid.`;
      case "curriculum_without_asio_id":
        return "Ühel õppekaval puudub ASIO kood. Vali õppekavad uuesti.";
      case "not_configured":
        return "Otsing ei ole veel seadistatud. Proovi hiljem uuesti.";
      case "deadline":
        return OUT_OF_TIME;
    }
  }
  if (error instanceof AsioError) {
    switch (error.kind) {
      case "budget":
        return "Otsing vajaks ASIOst liiga palju andmeid. Vali vähem õppekavu, ruume või päevi.";
      case "deadline":
        return OUT_OF_TIME;
      case "http":
      case "network":
        return "ASIO ei vasta praegu. Proovi mõne minuti pärast uuesti.";
      case "layout":
        return "ASIO lehekülg on muutunud ja seda ei saa lugeda. Anna sellest meeskonnale teada.";
      case "relay":
        return "Ühendus ASIOga on valesti seadistatud. Anna sellest meeskonnale teada.";
    }
  }
  if (error instanceof MatchError) {
    switch (error.code) {
      case "day_too_long":
      case "too_many_starts":
      case "too_many_weeks":
      case "too_many_pairs":
        return TOO_MANY_TIMES;
      case "invalid_weight":
        return "Keerukusklassi kaal peab olema 0 ja 1 vahel.";
      case "solver_failed":
        return "Parima aja valimine ebaõnnestus. Proovi uuesti.";
    }
  }
  return TRY_AGAIN;
}

/** The user's message for a failed search, never longer than the column allows. */
export function errorMessage(error: unknown): string {
  // The database counts characters, so cut by code points, never inside a pair.
  const characters = Array.from(message(error));
  return characters.length <= MAX_ERROR_LENGTH ? characters.join("") : `${characters.slice(0, MAX_ERROR_LENGTH - 1).join("")}…`;
}
