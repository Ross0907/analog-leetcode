import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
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
  title: {
    default: "AnaCode — Practice electronics by designing circuits",
    template: "%s · AnaCode",
  },
  description: "A spec-driven practice and judging platform for analog circuit designers.",
  icons: {
    icon: "/favicon.svg",
    shortcut: "/favicon.svg",
  },
  openGraph: {
    type: "website",
    title: "AnaCode — Practice electronics by designing circuits",
    description: "Draw schematics, inspect waveforms, and solve analog electronics design problems.",
    siteName: "AnaCode",
    images: [{
      url: "/og.png",
      width: 1536,
      height: 1024,
      alt: "AnaCode textbook schematic and oscilloscope waveform",
    }],
  },
  twitter: {
    card: "summary_large_image",
    title: "AnaCode — Practice electronics by designing circuits",
    description: "Draw schematics, inspect waveforms, and solve analog electronics design problems.",
    images: ["/og.png"],
  },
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
