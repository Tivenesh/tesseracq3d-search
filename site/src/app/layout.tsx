import type { Metadata, Viewport } from "next";
import { preload } from "react-dom";
import { fontVars } from "./fonts";
import Preloader from "@/components/Preloader";
import { sceneUrl } from "@/lib/data";
import "./globals.css";

export const metadata: Metadata = {
  title: "Tesseracq3d Search by Tesseracq Labs: type a phrase, land a pin in a 3D scan",
  description:
    "Tesseracq3d Search is a Tesseracq Labs project: open-vocabulary search inside a live 3D Gaussian splat. The text model runs in your browser; no backend, no API calls.",
};
export const viewport: Viewport = { themeColor: "#0b0b0a", colorScheme: "dark" };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  // Start the 7 MB splat and the small scene files while the JS boots (same-origin fetch, so crossOrigin anonymous matches).
  for (const f of ["chili-salmon-bowl.spz", "regions.json", "presets.json"]) preload(sceneUrl(f), { as: "fetch", crossOrigin: "anonymous" });
  return (
    <html lang="en" className={fontVars}>
      <body className="tq-root">
        <Preloader />
        {children}
      </body>
    </html>
  );
}
