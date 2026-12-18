import type { TieRule } from "./types";

/**
 * Tie rule (shown in the UI):
 *  - default "rematch": first tie -> instant rematch, same songs, 20 s; every hold is cancelled
 *    (nobody pays for a tie). If the rematch ties too -> all holds cancelled again and the host picks
 *    which song plays ("Tie broken by host").
 *  - "host_pick": the host picks on the first tie (holds still all cancelled).
 */
export function nextStepAfterTie(tieDepth: number, rule: TieRule): "rematch" | "host_pick" {
  if (rule === "host_pick") return "host_pick";
  return tieDepth === 0 ? "rematch" : "host_pick";
}

export const TIE_RULE_TEXT: Record<TieRule, string> = {
  rematch: "Tie → everyone refunded, instant 20 s rematch. Tie again → host picks the song.",
  host_pick: "Tie → everyone refunded, host picks the song.",
};
