import type { Metadata } from "next";
import { getSessionInfo } from "@/lib/server/auth";
import { Providers } from "@/terraspec/providers";
import "./globals.css";

export const metadata: Metadata = {
  title: "TERRASPEC — Geospatial Decision Support · Panabo City",
  description: "Geospatial decision support for land-use suitability in the 40 barangays of Panabo City.",
  icons: { icon: { url: "/favicon-64.png", type: "image/png" }, shortcut: "/favicon-64.png" },
};

const FONTS_URL =
  "https://fonts.googleapis.com/css2?family=IBM+Plex+Sans:wght@400;500;600&family=IBM+Plex+Mono:wght@400;500&family=Geist:wght@400;500;600;700&family=Geist+Mono:wght@400;500;600&family=Fraunces:opsz,wght@9..144,300;9..144,400;9..144,500&display=swap";

export default async function RootLayout({ children }: LayoutProps<"/">) {
  const session = await getSessionInfo();

  return (
    <html lang="en" className="light" suppressHydrationWarning>
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="" />
        {/* The same web fonts as the Laravel page head (welcome.blade.php) */}
        <link href={FONTS_URL} rel="stylesheet" />
      </head>
      <body>
        <Providers initialSession={session}>{children}</Providers>
      </body>
    </html>
  );
}
