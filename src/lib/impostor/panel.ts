import { z } from "zod";
import panelJson from "../../../rules/impostor-prompts.json";
import { INTENTS, type Panel, type PanelPrompt } from "./types";

const PanelFileSchema = z
  .object({
    version: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    prompts: z
      .array(
        z
          .object({
            id: z.string().regex(/^[a-z0-9-]+$/),
            intent: z.enum(INTENTS),
            text: z.string().min(1).max(300).includes("{brand}"),
          })
          .strict(),
      )
      .min(1),
    freeHostingHosts: z.object({ hosts: z.array(z.string().regex(/^[a-z0-9.-]+$/)) }).passthrough(),
  })
  .passthrough()
  .superRefine((p, ctx) => {
    const ids = new Set<string>();
    for (const q of p.prompts) {
      if (ids.has(q.id)) ctx.addIssue({ code: "custom", message: `duplicate prompt id '${q.id}'`, path: ["prompts"] });
      ids.add(q.id);
    }
  });

/** The dated prompt panel from rules/impostor-prompts.json (PRD-08 requirement 3). */
export function loadPanel(data: unknown = panelJson): Panel {
  const p = PanelFileSchema.parse(data);
  return { version: p.version, prompts: p.prompts, freeHostingHosts: p.freeHostingHosts.hosts };
}

/** The question as asked: the panel text with the brand name in place. Nothing about the visitor is added. */
export function questionFor(prompt: PanelPrompt, brand: string): string {
  return prompt.text.split("{brand}").join(brand);
}
