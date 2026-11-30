import type { Metadata, Viewport } from "next";
import { headers } from "next/headers";
import "./globals.css";

const nightModeBootstrap = `(function(){var hour=new Date().getHours();var night=hour>=18||hour<6;try{var saved=localStorage.getItem("storygen2-night-mode");if(saved)night=saved==="night";}catch(e){}if(night)document.documentElement.classList.add("storygen-night");})();`;

// viewport-fit=cover lets the page draw under the iOS status bar, which makes
// env(safe-area-inset-*) real values instead of zero — the reader header was
// colliding with the clock and battery icons on every page.
export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
};

export async function generateMetadata(): Promise<Metadata> {
  const requestHeaders = await headers();
  const host = requestHeaders.get("x-forwarded-host") ?? requestHeaders.get("host") ?? "localhost:3000";
  const protocol = requestHeaders.get("x-forwarded-proto") ?? (host.startsWith("localhost") ? "http" : "https");
  const base = new URL(`${protocol}://${host}`);
  const title = "StoryGen — Sam’s bedtime stories";
  const description = "Sam’s drawing or brick build comes alive in a warm, illustrated bedtime adventure.";
  const socialImage = new URL("/og-storygen-night.png", base).toString();

  return {
    metadataBase: base,
    title,
    description,
    robots: { index: false, follow: false, nocache: true },
    icons: { icon: "/favicon.svg", shortcut: "/favicon.svg" },
    openGraph: { title, description, type: "website", images: [{ url: socialImage, width: 1200, height: 630, alt: "A child’s brick-car drawing rolling into an illustrated bedtime story" }] },
    twitter: { card: "summary_large_image", title, description, images: [socialImage] },
  };
}

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head><script dangerouslySetInnerHTML={{ __html: nightModeBootstrap }} /></head>
      <body className="antialiased">
        {children}
      </body>
    </html>
  );
}
