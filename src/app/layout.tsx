import type { Metadata, Viewport } from "next";
import { Geist } from "next/font/google";
import "./globals.css";
import { Pwa } from "@/components/client";

const geist = Geist({ variable: "--font-geist-sans", subsets: ["latin"] });

export const metadata: Metadata = { title: { default: "MedPath", template: "%s | MedPath" }, description: "Medical store and pathology management", robots: { index: false }, appleWebApp: { capable: true, title: "MedPath" } };
export const viewport: Viewport = { themeColor: "#0f5c8c" };

export default function RootLayout({ children }: LayoutProps<"/">) {
  return <html lang="en-IN" className={geist.variable}><body>{children}<Pwa /></body></html>;
}
