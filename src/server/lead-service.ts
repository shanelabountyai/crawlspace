import { hubspotOwnershipFields } from "@/lib/ownership";
import { pdfFileName, renderReportPdf } from "@/lib/report/pdf";
import { PDF_GATE_TEXT } from "@/lib/report/words";
import { hubspotFromEnv, type LeadSink } from "./hubspot";
import { HOUR_MS, PDF_PER_SCAN_PER_HOUR, WindowCounter, type PdfLimits } from "./limits";
import { LeadStore, type LeadView, type ScanStore } from "./store";

/** Gate submissions accepted per scan per hour (D-38); the number lives with the other limits. */
export const LEADS_PER_SCAN_PER_HOUR = PDF_PER_SCAN_PER_HOUR;
export const MAX_EMAIL_LENGTH = 254;
// Syntax check only (no double opt-in in v1, D-38): local@domain.tld, no spaces, one @.
const EMAIL_RE = /^[^\s@<>()[\]\\,;:"]+@[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?)+$/;

export function normaliseEmail(input: unknown): string | null {
  if (typeof input !== "string") return null;
  const e = input.trim();
  if (!e || e.length > MAX_EMAIL_LENGTH || !EMAIL_RE.test(e)) return null;
  const at = e.lastIndexOf("@");
  return `${e.slice(0, at)}@${e.slice(at + 1).toLowerCase()}`;
}

export interface PdfFile {
  bytes: Uint8Array;
  fileName: string;
}

export type GateResult = { ok: true; lead: LeadView; pdf: PdfFile } | { ok: false; status: 400 | 404 | 409 | 410 | 429; error: string };

/** Build the PDF of a finished scan; null when the scan is unknown or has no report. */
export async function scanPdf(scans: ScanStore, id: string): Promise<PdfFile | null> {
  const scan = await scans.get(id);
  if (!scan || scan.status !== "done" || !scan.report) return null;
  const r = scan.report;
  // The impostor check's full log goes only into the PDF, behind the gate (PRD-08 requirement 11)
  const impostor = r.citedSites ? await scans.impostorRecord(id) : null;
  // The questionnaire's answers (PRD-09): only when the view has a result, i.e. answered and the flag on
  const answers = r.ownership ? await scans.ownershipRecord(id) : null;
  const ownership = r.ownership && answers ? { record: answers, summary: r.ownership } : null;
  const bytes = await renderReportPdf({ finalUrl: r.finalUrl, enteredUrl: scan.url, scorecard: r.scorecard, fixList: r.fixList, crawl: r.crawl, impostor, ...(ownership ? { ownership } : {}) });
  return { bytes, fileName: pdfFileName(r.finalUrl, r.scorecard.fetchedAt) };
}

export interface GateOptions {
  /** The bucket this request is counted in: `clientKey(req)` (D-78). Absent → the shared bucket. */
  client?: string;
  /**
   * The visitor ticked the box on the gate (PRD-03 requirement 5, D-132). Only the boolean `true` counts. Without it
   * nothing is sent to HubSpot, whatever the flag says; the PDF and the local lead are the same either way (D-36).
   */
  consent?: boolean;
}

/**
 * The email gate in front of the PDF (D-35, D-36, D-38): validate, store the lead locally, optionally submit it to
 * HubSpot (flag off by default, and only when the visitor ticked the consent box; a failure is recorded on the lead
 * and never blocks the PDF), then return the PDF.
 *
 * Limits (PRD-03 requirement 4): per scan and in total per hour, counted in the database inside the transaction
 * that inserts the lead; per client address per hour, counted in memory (leads do not record an address) with the
 * place taken before the first write and given back if the request is then refused. A service built without
 * `limits` applies only the per-scan one; production passes all three (`resolvePdfLimits`).
 */
export class LeadService {
  constructor(
    readonly scans: ScanStore,
    readonly leads: LeadStore,
    private readonly sink: LeadSink | null = hubspotFromEnv(),
    private readonly now: () => Date = () => new Date(),
    private readonly limits: PdfLimits = {},
  ) {}

  private readonly perClient = new WindowCounter(HOUR_MS);

  get hubspotEnabled(): boolean {
    return this.sink !== null;
  }

  async requestPdf(scanId: string, rawEmail: unknown, pageUri: string, opts: GateOptions = {}): Promise<GateResult> {
    const email = normaliseEmail(rawEmail);
    if (!email) return { ok: false, status: 400, error: "enter a valid email address to download the PDF" };
    const scan = await this.scans.get(scanId);
    if (!scan) return { ok: false, status: 404, error: "no such scan" };
    if (scan.expired) return { ok: false, status: 410, error: PDF_GATE_TEXT.expired }; // emptied by retention (PRD-03 requirement 7)
    if (scan.status !== "done" || !scan.report) return { ok: false, status: 409, error: "this scan has not finished, so there is no report to download yet" };
    const at = this.now().getTime();
    const client = opts.client ?? "shared";
    const perClient = this.limits.perClientPerHour;
    // Check and take the client's place in one synchronous step, so posts that arrive together cannot all pass.
    if (perClient !== undefined && this.perClient.count(client, at) >= perClient) return { ok: false, status: 429, error: PDF_GATE_TEXT.limit };
    const giveBack = perClient !== undefined ? this.perClient.take(client, at) : null;
    let lead: LeadView;
    try {
      const made = await this.leads.createWithinLimits(scanId, email, {
        since: new Date(at - HOUR_MS),
        perScan: this.limits.perScanPerHour ?? PDF_PER_SCAN_PER_HOUR,
        total: this.limits.totalPerHour,
      });
      if (made === "scan-limit" || made === "total-limit") {
        giveBack?.();
        return { ok: false, status: 429, error: made === "scan-limit" ? PDF_GATE_TEXT.scanLimit : PDF_GATE_TEXT.limit };
      }
      lead = made;
    } catch (e) {
      giveBack?.();
      throw e;
    }
    if (this.sink && opts.consent !== true) {
      // HubSpot is on but the box was not ticked: stored locally only, and the lead says why it was not sent.
      await this.leads.setHubSpot(lead.id, "no-consent");
      lead.hubspotStatus = "no-consent";
    } else if (this.sink) {
      // The questionnaire's results go with the email only when the scan has them and the flag is on (PRD-09 section 9)
      const answers = scan.report.ownership ? await this.scans.ownershipRecord(scanId) : null;
      const fields = answers && scan.report.ownership ? hubspotOwnershipFields(answers, scan.report.ownership) : [];
      const ctx = { pageUri, pageName: `Crawlspace report: ${scan.url}` };
      let r = await this.sink.submit(email, fields.length ? { ...ctx, fields } : ctx);
      // HubSpot refused a submission that carried the questionnaire's fields (HTTP 4xx, e.g. a property that is not on
      // the form): send the email alone, once, so the lead is not lost over the extra fields (Shane, 2026-12-24, D-229).
      // Not on a timeout, a network failure or a 5xx: those say nothing about the fields. Without fields nothing changes.
      if (fields.length && r.status === "failed" && r.httpStatus !== undefined && r.httpStatus >= 400 && r.httpStatus < 500) {
        const refused = r.httpStatus;
        r = await this.sink.submit(email, ctx);
        if (r.status === "sent") console.error(`crawlspace: HubSpot refused the ownership fields of scan ${scanId} (HTTP ${refused}); the email was sent without them`);
      }
      if (r.status === "sent") {
        await this.leads.setHubSpot(lead.id, "sent");
        lead.hubspotStatus = "sent";
      } else {
        await this.leads.setHubSpot(lead.id, "failed", r.error);
        lead.hubspotStatus = "failed";
        lead.hubspotError = r.error;
      }
    }
    const pdf = await scanPdf(this.scans, scanId);
    if (!pdf) return { ok: false, status: 409, error: "this scan has no report to download" };
    return { ok: true, lead, pdf };
  }
}
