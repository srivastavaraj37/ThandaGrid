import type { Metadata, Viewport } from "next";
import { Anek_Latin } from "next/font/google";
import "./globals.css";
import { AppRuntime } from "@/components/app-runtime";
import { Shortcuts } from "@/components/site/shortcuts";
import { CursorLight } from "@/components/site/cursor-light";

const anek = Anek_Latin({ variable: "--font-anek", subsets: ["latin"], display: "swap" });

const ABOUT = "ThandaGrid cuts the evening AC peak without making the room hot, using the ACs homes already own.";

export const metadata: Metadata = {
  metadataBase: new URL("https://thanda-grid.vercel.app"),
  title: { default: "ThandaGrid", template: "%s · ThandaGrid" },
  description: ABOUT,
  openGraph: { type: "website", siteName: "ThandaGrid", locale: "en_IN", title: "ThandaGrid", description: ABOUT },
  twitter: { card: "summary_large_image" },
  manifest: "/manifest.webmanifest",
  applicationName: "ThandaGrid",
  appleWebApp: { capable: true, title: "ThandaGrid", statusBarStyle: "default" },
  icons: {
    icon: [
      { url: "/icons/logo.svg", type: "image/svg+xml" },
      { url: "/icons/favicon-48.png", sizes: "48x48", type: "image/png" },
    ],
    apple: "/icons/apple-touch-icon.png",
  },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#ffffff" },
    { media: "(prefers-color-scheme: dark)", color: "#08090a" },
  ],
};

// Applies the saved theme before first paint, so there is no flash.
const themeScript = `try{if(localStorage.getItem('tg-theme')==='dark')document.documentElement.classList.add('dark')}catch(e){}`;

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en" className={anek.variable} suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeScript }} />
      </head>
      <body className="antialiased">
        <AppRuntime />
        <CursorLight />
        {children}
        <Shortcuts />
      </body>
    </html>
  );
}
