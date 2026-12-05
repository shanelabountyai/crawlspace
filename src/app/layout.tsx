import type { Metadata } from "next";
import type { ReactNode } from "react";
import { ORG_JSONLD } from "@/lib/dogfood";
import "./globals.css";

export const metadata: Metadata = {
  title: "Crawlspace",
  description: "Agent-readiness scanner: how well can AI agents read and act on your site?",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body>
        <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(ORG_JSONLD) }} />
        {children}
      </body>
    </html>
  );
}
