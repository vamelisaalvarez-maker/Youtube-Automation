import type { Metadata, Viewport } from "next";
import "@fontsource-variable/archivo/standard.css";
import "@fontsource-variable/instrument-sans";
import "./globals.css";

export const metadata: Metadata = { title: { default: "Channel desk", template: "%s | Channel desk" }, description: "Plan, make, review and publish YouTube videos", robots: { index: false } };
export const viewport: Viewport = { themeColor: "#14171f", colorScheme: "dark" };
export default function Root({ children }: { children: React.ReactNode }) {
  return <html lang="en"><body>{children}</body></html>;
}
