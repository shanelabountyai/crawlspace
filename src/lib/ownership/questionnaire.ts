/**
 * The ownership questionnaire (PRD-09 section 4): who owns agent readiness, in people, process and accountability.
 * Data, not logic: the scoring in `score.ts` reads only `pillar` and each option's `points`.
 *
 * DRAFT wording, Shane edits. Each option describes something a team does or does not do (behaviour), not an opinion
 * of itself. The options are always in order of points, 0 to 3. Changing a question or an option's meaning means
 * bumping OWNERSHIP_VERSION: stored answers of another version then read as "not answered" (D-198 item 6).
 */
export const OWNERSHIP_VERSION = 1;

export const PILLARS = ["people", "process", "accountability"] as const;
export type Pillar = (typeof PILLARS)[number];

export interface OwnershipOption {
  points: 0 | 1 | 2 | 3;
  label: string;
}

export interface OwnershipQuestion {
  /** Stable id: stored with the answers and sent to HubSpot. Never reuse an id for a different question. */
  id: string;
  pillar: Pillar;
  prompt: string;
  options: readonly [OwnershipOption, OwnershipOption, OwnershipOption, OwnershipOption];
}

const opts = (a: string, b: string, c: string, d: string): OwnershipQuestion["options"] => [
  { points: 0, label: a },
  { points: 1, label: b },
  { points: 2, label: c },
  { points: 3, label: d },
];

export const OWNERSHIP_QUESTIONS: readonly OwnershipQuestion[] = Object.freeze([
  // People
  {
    id: "owner",
    pillar: "people",
    prompt: "Who looks after how AI assistants and agents read and use your website?",
    options: opts(
      "No one has been asked to",
      "Someone does when it comes up, on top of other work",
      "A named person has it as part of their role",
      "A named person has it in their written goals or job description",
    ),
  },
  {
    id: "sponsor",
    pillar: "people",
    prompt: "When a decision about AI agents and your site needs budget or a trade-off, who makes it?",
    options: opts(
      "It has not come up, or no one would know who",
      "Whoever raises it pushes it through informally",
      "A named leader, case by case",
      "A named leader with a standing budget or remit for it",
    ),
  },
  {
    id: "teams",
    pillar: "people",
    prompt: "In the last three months, which teams have worked together on how AI agents use your site?",
    options: opts(
      "None",
      "One team on its own",
      "Two teams, for example marketing and web",
      "Marketing, web and at least one of legal, support or commerce",
    ),
  },
  {
    id: "skills",
    pillar: "people",
    prompt: "What has your team done to learn how AI agents read websites (robots.txt rules for AI crawlers, structured data, llms.txt)?",
    options: opts(
      "Nothing yet",
      "Someone has read about it",
      "Someone has changed the site because of it",
      "It is in a shared guide or in onboarding",
    ),
  },
  // Process
  {
    id: "review",
    pillar: "process",
    prompt: "How often does someone check how AI assistants describe or cite your brand?",
    options: opts("Never", "Once, or when something went wrong", "A few times a year", "On a set schedule, monthly or more often"),
  },
  {
    id: "release",
    pillar: "process",
    prompt: "When the site changes (a redesign, a new checkout, a new CMS), is agent access checked before release?",
    options: opts(
      "No release checklist mentions it",
      "Someone remembers sometimes",
      "It is on the checklist for big releases",
      "It is on every release checklist and someone signs it off",
    ),
  },
  {
    id: "crawlers",
    pillar: "process",
    prompt: "Is there a decision on which AI crawlers may read your site?",
    options: opts(
      "No one has looked at robots.txt for this",
      "robots.txt was changed, but the reason was not written down",
      "The decision is written down",
      "It is written down, with an owner and a date to review it",
    ),
  },
  // Accountability
  {
    id: "measure",
    pillar: "accountability",
    prompt: "Do you track visits or leads that come from AI assistants?",
    options: opts("No", "We have looked once", "It is in a report someone reads", "It is in a regular report with a target"),
  },
  {
    id: "incident",
    pillar: "accountability",
    prompt: "If an AI assistant gave customers a wrong price, a wrong policy or a link that is not yours, what would happen?",
    options: opts(
      "We would probably not find out",
      "We would hear from a customer and someone would improvise",
      "We know who would handle it",
      "A written process with an owner covers it",
    ),
  },
  {
    id: "leadership",
    pillar: "accountability",
    prompt: "Is agent readiness reported to leadership?",
    options: opts("Never", "It has come up once", "It is mentioned in updates when relevant", "It is a standing item with a measure"),
  },
] as const satisfies readonly OwnershipQuestion[]);

/** The pillars' display names. DRAFT, Shane edits. */
export const PILLAR_NAME: Record<Pillar, string> = { people: "People", process: "Process", accountability: "Accountability" };

/** Form field name of one question's radio group on the scan form (a plain form post works without JavaScript). */
export const answerField = (questionId: string) => `own-${questionId}`;
