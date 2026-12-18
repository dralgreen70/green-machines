import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import Link from "next/link";
import "./globals.css";
import { LogoMark, Wordmark } from "@/components/brand/Logo";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  metadataBase: new URL(process.env.NEXT_PUBLIC_SITE_URL ?? "https://green-machines.vercel.app"),
  title: "LaneReel | Every swim, replayed",
  description:
    "Turn your swimmer's meet times into broadcast-style race replays. Race their last best, see every drop, and share a reel with the family.",
  applicationName: "LaneReel",
  openGraph: { siteName: "LaneReel", type: "website" },
};

const NAV = [
  { href: "/race", label: "Race Studio", short: "Race" },
  { href: "/recap", label: "Recaps" },
  { href: "/upload", label: "Add a meet", short: "Upload" },
];

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body className={`${geistSans.variable} ${geistMono.variable} antialiased`}>
        <nav className="sticky top-0 z-50 border-b border-slate-800 bg-slate-950/90 text-white backdrop-blur">
          <div className="mx-auto flex max-w-6xl items-center justify-between gap-3 px-4 py-3">
            <Link href="/" className="flex items-center gap-2" aria-label="LaneReel home">
              <LogoMark className="h-8 w-8" />
              <Wordmark className="hidden text-lg min-[350px]:inline min-[400px]:text-xl sm:text-2xl" />
            </Link>
            <div className="flex items-center justify-end gap-x-3 text-sm font-semibold sm:gap-x-6">
              {NAV.map((item) => (
                <Link key={item.href} href={item.href} className="text-slate-300 transition-colors hover:text-white">
                  {item.short ? (
                    <>
                      <span className="sm:hidden">{item.short}</span>
                      <span className="hidden sm:inline">{item.label}</span>
                    </>
                  ) : (
                    item.label
                  )}
                </Link>
              ))}
              <Link
                href="/account"
                className="rounded-full border border-slate-700 px-2.5 py-1 text-slate-200 sm:px-3 transition-colors hover:border-emerald-400 hover:text-white"
              >
                <span className="sm:hidden">Me</span>
                <span className="hidden sm:inline">My swimmers</span>
              </Link>
            </div>
          </div>
        </nav>
        {children}
        <footer className="border-t border-slate-800 bg-slate-950 py-10 text-slate-400">
          <div className="mx-auto flex max-w-6xl flex-col gap-6 px-4 text-sm sm:flex-row sm:items-center sm:justify-between">
            <div>
              <Link href="/" className="flex items-center gap-2 text-white">
                <LogoMark className="h-6 w-6" />
                <Wordmark className="text-lg" />
              </Link>
              <p className="mt-1">Every swim, replayed.</p>
            </div>
            <div className="flex flex-wrap gap-x-5 gap-y-2">
              <Link href="/race" className="hover:text-white">Race Studio</Link>
              <Link href="/recap" className="hover:text-white">Recaps</Link>
              <Link href="/upload" className="hover:text-white">Add a meet</Link>
              <Link href="/swimmers" className="hover:text-white">Where it started: The Green Machines</Link>
              <Link href="/account" className="hover:text-white">My swimmers</Link>
              <Link href="/admin" className="hover:text-white">Admin</Link>
            </div>
          </div>
        </footer>
      </body>
    </html>
  );
}
