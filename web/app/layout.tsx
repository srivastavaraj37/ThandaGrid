import type { Metadata, Viewport } from "next";
import { Inter } from "next/font/google";
import "./globals.css";
import { AppRuntime } from "@/components/app-runtime";

const inter = Inter({ variable: "--font-inter", subsets: ["latin"], display: "swap" });

export const metadata: Metadata = {
  title: { default: "ThandaGrid", template: "%s · ThandaGrid" },
  description: "ThandaGrid cuts the evening AC peak without making the room hot, using the ACs homes already own.",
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
    { media: "(prefers-color-scheme: light)", color: "#f4f7f5" },
    { media: "(prefers-color-scheme: dark)", color: "#0b1210" },
  ],
};

// Applies the saved theme before first paint, so there is no flash.
const themeScript = `try{if(localStorage.getItem('tg-theme')==='dark')document.documentElement.classList.add('dark')}catch(e){}`;

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeScript }} />
      </head>
      <body className={`${inter.variable} antialiased`}>
        <AppRuntime />
        {children}
      </body>
    </html>
  );
}
