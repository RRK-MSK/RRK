import type { Metadata } from "next";
import Script from "next/script";
import { Instrument_Serif, Inter, Oswald, Plus_Jakarta_Sans } from "next/font/google";
import type { ReactNode } from "react";

import { AppFrame } from "@/components/crm/app-frame";
import { ScrollReset } from "@/components/site/scroll-reset";
import { BottomNav } from "@/components/site/bottom-nav";
import { TelegramSubscriberSync } from "@/components/site/telegram-subscriber-sync";

import "./globals.css";

const inter = Inter({
  subsets: ["latin", "cyrillic"],
  variable: "--font-sans",
});

const plusJakartaSans = Plus_Jakarta_Sans({
  subsets: ["latin"],
  variable: "--font-ui",
});

const oswald = Oswald({
  subsets: ["latin", "cyrillic"],
  weight: "600",
  variable: "--font-display",
});

const instrumentSerif = Instrument_Serif({
  subsets: ["latin"],
  weight: "400",
  style: "italic",
  variable: "--font-serif",
});

export const metadata: Metadata = {
  title: "РРК",
  description: "Русский Разговорный Клуб",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="ru" suppressHydrationWarning>
      <head>
        <Script src="https://telegram.org/js/telegram-web-app.js" strategy="afterInteractive" />
      </head>
      <body
        className={`${inter.variable} ${plusJakartaSans.variable} ${oswald.variable} ${instrumentSerif.variable}`}
        suppressHydrationWarning
      >
        <ScrollReset />
        <TelegramSubscriberSync />
        <AppFrame>{children}</AppFrame>
        <BottomNav />
      </body>
    </html>
  );
}
