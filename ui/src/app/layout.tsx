import "./globals.css";
// BRAND: the Voice AiLunaPro design layer. MUST stay AFTER globals.css — it
// wins same-specificity ties by source order. Losing this line reverts the app
// to Dograh's look; scripts/verify-brand.sh fails the build if it goes. See BRAND.md.
import "../styles/ailunapro.css";

import { GoogleTagManager } from "@next/third-parties/google";
import type { Metadata } from "next";
import { Geist, Geist_Mono, Inter, Sora } from "next/font/google";
import { Suspense } from "react";

import { DomLocalizer } from "@/components/brand/DomLocalizer";
import ChatwootWidget from "@/components/ChatwootWidget";
import { EventBanner } from "@/components/EventBanner";
import AppLayout from "@/components/layout/AppLayout";
import MetaPixel from "@/components/MetaPixel";
import PostHogIdentify from "@/components/PostHogIdentify";
import ReoProvider from "@/components/ReoProvider";
import { SentryErrorBoundary } from "@/components/SentryErrorBoundary";
import SpinLoader from "@/components/SpinLoader";
import { ThemeProvider } from "@/components/ThemeProvider";
import { Toaster } from "@/components/ui/sonner";
import { AppConfigProvider } from "@/context/AppConfigContext";
import { DograhAccountProvider } from "@/context/DograhAccountContext";
import { OnboardingProvider } from "@/context/OnboardingContext";
import { OrgConfigProvider } from "@/context/OrgConfigContext";
import { TelephonyConfigWarningsProvider } from "@/context/TelephonyConfigWarningsContext";
import { CurrencyProvider } from "@/components/brand/CurrencyMenu";
import { RefCapture } from "@/components/brand/RefCapture";
import { I18nProvider } from "@/i18n";
import { dictionaryFor } from "@/i18n/dictionaries";
import { getServerLocale } from "@/i18n/server";
import { AuthProvider } from "@/lib/auth";


const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

// BRAND: the two faces the design layer reads as --al-font-body / --al-font-display.
const inter = Inter({
  variable: "--font-inter",
  subsets: ["latin"],
  display: "swap",
});

const sora = Sora({
  variable: "--font-sora",
  subsets: ["latin"],
  weight: ["600", "700"],
  display: "swap",
});

// BRAND: title and description follow the visitor's language (English default).
export async function generateMetadata(): Promise<Metadata> {
  const t = dictionaryFor(await getServerLocale());
  return {
    title: "Voice AiLunaPro",
    description: t.meta.description,
  };
}

export default async function RootLayout({
  children
}: {
  children: React.ReactNode
}) {
  // BRAND: language chosen from the menu, read server-side so the first paint
  // is already translated. English when none was ever picked. See BRAND.md.
  const locale = await getServerLocale();
  const gtmId = process.env.NEXT_PUBLIC_GTM_ID?.trim();
  const metaPixelId = process.env.NEXT_PUBLIC_META_PIXEL_ID?.trim();
  const reoClientId = process.env.NEXT_PUBLIC_REO_CLIENT_ID?.trim();
  // Voice AiLunaPro Cloud only. Self-hosted/OSS installs leave this blank and never
  // render the event bar — same gating shape as the Meta Pixel above.
  const showEventBanner = process.env.NEXT_PUBLIC_EVENT_BANNER?.trim() === "1";

  return (
    <html lang={locale} className="dark" suppressHydrationWarning>
      <head>
        {/* Inline script to prevent flash of light theme - runs before React hydrates.
            Dark is the locked default: only an explicit stored 'light' opts out. */}
        <script
          dangerouslySetInnerHTML={{
            __html: `
              (function() {
                try {
                  var theme = localStorage.getItem('theme');
                  if (theme === 'light') {
                    document.documentElement.classList.remove('dark');
                  } else {
                    document.documentElement.classList.add('dark');
                  }
                } catch (e) {
                  document.documentElement.classList.add('dark');
                }
              })();
            `,
          }}
        />
      </head>
      <body
        suppressHydrationWarning
        className={`${geistSans.variable} ${geistMono.variable} ${inter.variable} ${sora.variable} antialiased`}>
        {gtmId ? <GoogleTagManager gtmId={gtmId} /> : null}
        {metaPixelId ? <MetaPixel pixelId={metaPixelId} /> : null}
        <ThemeProvider attribute="class" defaultTheme="dark" enableSystem={false} disableTransitionOnChange>
          <SentryErrorBoundary>
            {/* Above the app chrome on every route (auth pages included). It
                is sticky at top-0 and publishes --event-banner-h, which the
                header/sidebar offsets in AppLayout + globals.css consume. */}
            {showEventBanner ? <EventBanner /> : null}
            <I18nProvider initialLocale={locale}>
            {/* BRAND: translates + rebrands the upstream screens. See BRAND.md §6. */}
            <DomLocalizer />
            {/* OURS: credits influencer codes (?ref=LUNA-…). */}
            <RefCapture />
            <CurrencyProvider>
            <AuthProvider>
              <AppConfigProvider>
                <Suspense fallback={<SpinLoader />}>
                  <OrgConfigProvider>
                    <TelephonyConfigWarningsProvider>
                      <OnboardingProvider>
                        <DograhAccountProvider>
                          <PostHogIdentify />
                          {reoClientId ? <ReoProvider clientId={reoClientId} /> : null}
                          <AppLayout>
                            {children}
                          </AppLayout>
                          <Toaster />
                          <ChatwootWidget />
                        </DograhAccountProvider>
                      </OnboardingProvider>
                    </TelephonyConfigWarningsProvider>
                  </OrgConfigProvider>
                </Suspense>
              </AppConfigProvider>
            </AuthProvider>
            </CurrencyProvider>
            </I18nProvider>
          </SentryErrorBoundary>
        </ThemeProvider>
      </body>
    </html>
  );
}
