import type { Metadata, Viewport } from "next";
import { Footer } from "@/components/Footer";
import { Header } from "@/components/Header";
import "./globals.css";

export const metadata: Metadata = {
  metadataBase: new URL("https://harness-atlas.example"),
  title: {
    default: "Harness Atlas | Interactive Wire Protection Study",
    template: "%s | Harness Atlas",
  },
  description:
    "An unofficial, interactive engineering study of wire-harness protection systems and selection logic.",
  robots: {
    index: true,
    follow: true,
  },
  openGraph: {
    title: "Harness Atlas",
    description:
      "A procedural 3D catalog and engineering selector for wire-harness protection.",
    type: "website",
  },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  themeColor: "#f4f2eb",
};

export default function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en" data-scroll-behavior="smooth">
      <body>
        <a className="skip-link" href="#main">
          Skip to content
        </a>
        <Header />
        <main id="main">{children}</main>
        <Footer />
      </body>
    </html>
  );
}
