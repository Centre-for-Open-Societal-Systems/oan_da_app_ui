import type { Metadata } from "next";
import { cookies } from "next/headers";
import { Inter } from "next/font/google";
import { Providers } from "@/app/providers";
import { LanguageGate } from "@/components/layout/LanguageGate";
import { LANGUAGE_COOKIE, languageOf } from "@/lib/language";
import "./globals.css";

const inter = Inter({
  variable: "--font-inter",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "DA (All Pages)",
  description: "DA Registry — module-based Next.js frontend",
};

export default async function RootLayout({ children }: LayoutProps<"/">) {
  // The language chosen in the header (LanguageSelector), kept in a cookie.
  const language = languageOf((await cookies()).get(LANGUAGE_COOKIE)?.value);
  return (
    <html
      lang={language}
      suppressHydrationWarning
      className={`${inter.variable} h-full antialiased`}
    >
      <body suppressHydrationWarning className="min-h-full flex flex-col">
        <LanguageGate language={language}>
          <Providers>{children}</Providers>
        </LanguageGate>
      </body>
    </html>
  );
}
