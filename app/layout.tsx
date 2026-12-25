import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import { homeDescription, homeTitle, siteIcon, siteName, siteOrigin } from "../lib/site-metadata";
import "./globals.css";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  metadataBase: new URL(siteOrigin),
  applicationName: siteName,
  title: {
    default: homeTitle,
    template: "%s | AnaCode",
  },
  description: homeDescription,
  icons: {
    icon: { url: siteIcon.url, type: siteIcon.type, sizes: `${siteIcon.width}x${siteIcon.height}` },
    apple: { url: "/apple-touch-icon.png", sizes: "180x180" },
  },
  robots: { googleBot: { "max-image-preview": "large" } },
  // Proves ownership in Google Search Console. Keep it, or the property loses verification.
  verification: { google: "nBzIqpAt57XLCeQMUu4AHNRSMIjXMsgVYz4tAaNQTf4" },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" data-scroll-behavior="smooth" suppressHydrationWarning>
      <head>
        <meta name="color-scheme" content="light dark" />
        <style suppressHydrationWarning>{`:root{background-color:#f8f9fb;color-scheme:light}:root[data-theme=dark]{background-color:#121212;color-scheme:dark}@media(prefers-color-scheme:dark){:root:not([data-theme=light]){background-color:#121212;color-scheme:dark}}`}</style>
        <script
          suppressHydrationWarning
          // This is a fixed local bootstrap script with no interpolated content.
          // eslint-disable-next-line @eslint-react/dom-no-dangerously-set-innerhtml
          dangerouslySetInnerHTML={{
            __html: `(function(){window.addEventListener("error",function(e){if(e.message==="ResizeObserver loop completed with undelivered notifications."||e.message==="ResizeObserver loop limit exceeded"){e.preventDefault();e.stopImmediatePropagation()}});var theme=matchMedia("(prefers-color-scheme: dark)").matches?"dark":"light";try{var saved=localStorage.getItem("anacode-theme");if(saved==="light"||saved==="dark")theme=saved}catch{}document.documentElement.dataset.theme=theme})();`,
          }}
        />
      </head>
      <body className={`${geistSans.variable} ${geistMono.variable} antialiased`}>
        {children}
      </body>
    </html>
  );
}
