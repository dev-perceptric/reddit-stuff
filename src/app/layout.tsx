import type { Metadata, Viewport } from "next";
import { Toaster } from "@/components/client";
import "./globals.css";

export const metadata: Metadata = { title: "reddit-stuff", robots: { index: false, follow: false } };
export const viewport: Viewport = { themeColor: "#fdfcfc" };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className="h-full">
      <body className="min-h-full font-sans antialiased">{children}<Toaster /></body>
    </html>
  );
}
