import { ImageResponse } from "next/og";

/** The og:image for the home page (D-170): 1200x630, drawn by next/og, no image file in the repo. */
export function GET() {
  return new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex", flexDirection: "column", justifyContent: "center", padding: 80, background: "#f7f7f4", color: "#16181d" }}>
        <div style={{ fontSize: 32, color: "#0f5e63" }}>Lab Intelligence</div>
        <div style={{ fontSize: 96, fontWeight: 700 }}>Crawlspace</div>
        <div style={{ fontSize: 40, color: "#3e434d" }}>Can AI agents shop, book or buy on your site?</div>
      </div>
    ),
    { width: 1200, height: 630 },
  );
}
