/**
 * Which screen a scan gets (PRD-03 requirements 7 and 9). Pure: the page passes the time in.
 *
 * A scan that still reads as waiting or running long after it must have ended (its failure could not be recorded,
 * or the server is not coming back to it) is shown as stopped, so the page neither polls nor reloads for ever. The
 * waits are the service's own numbers: a running scan has its deadline; a queued one can have the rest of the queue
 * ahead of it, each scan up to its deadline. One minute of grace on top.
 */
import { QUEUE_LIMIT, SCAN_DEADLINE_MS, SCAN_STALE_GRACE_MS } from "@/server/limits";

export type ScanScreen = { screen: "progress"; giveUpInMs: number } | { screen: "stale" } | { screen: "stopped" } | { screen: "expired" } | { screen: "report" };

export interface ScanFacts {
  status: "queued" | "running" | "done" | "failed";
  createdAt: string;
  startedAt: string | null;
  report: unknown | null;
  expired: boolean;
}

export function scanScreen(scan: ScanFacts, nowMs: number): ScanScreen {
  if (scan.status === "failed") return { screen: "stopped" };
  if (scan.status === "done") return scan.report ? { screen: "report" } : scan.expired ? { screen: "expired" } : { screen: "stale" };
  const running = scan.status === "running";
  const since = Date.parse((running ? scan.startedAt : null) ?? scan.createdAt);
  const allowed = (running ? SCAN_DEADLINE_MS : QUEUE_LIMIT * SCAN_DEADLINE_MS) + SCAN_STALE_GRACE_MS;
  const left = since + allowed - nowMs;
  return Number.isFinite(left) && left > 0 ? { screen: "progress", giveUpInMs: left } : { screen: "stale" };
}

/** The screen right now. The server page renders once per request, so reading the clock here is what is wanted. */
export function scanScreenNow(scan: ScanFacts): ScanScreen {
  return scanScreen(scan, Date.now());
}
