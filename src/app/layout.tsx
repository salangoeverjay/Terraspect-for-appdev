import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import { SiteHeader } from "@/components/site-header";
import { isSupabaseConfigured } from "@/lib/supabase/config";
import "./globals.css";

const geistSans = Geist({ variable: "--font-geist-sans", subsets: ["latin"] });
const geistMono = Geist_Mono({ variable: "--font-geist-mono", subsets: ["latin"] });

export const metadata: Metadata = {
  title: { default: "TerraSpec — Land Suitability for Panabo City", template: "%s · TerraSpec" },
  description: "Geospatial decision support for land-use suitability in the 40 barangays of Panabo City.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}>
      <body className="flex min-h-full flex-col font-sans">
        <SiteHeader />
        {!isSupabaseConfigured && (
          <p className="bg-amber-50 px-4 py-2 text-center text-sm text-amber-900">
            Supabase is not configured. Copy <code>.env.example</code> to <code>.env.local</code> and add your project keys.
          </p>
        )}
        <main className="flex-1">{children}</main>
        <footer className="border-t border-line bg-white">
          <div className="mx-auto max-w-6xl px-4 py-5 text-xs text-muted">
            TerraSpec · Data: Panabo City Comprehensive Land Use Plan 2020 · Basemap © OpenStreetMap contributors, © CARTO
          </div>
        </footer>
      </body>
    </html>
  );
}
