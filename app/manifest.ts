import type { MetadataRoute } from "next";
import { PROFILE } from "@/content/portfolio";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: `${PROFILE.brand} | ${PROFILE.name}`,
    short_name: PROFILE.brand,
    description: PROFILE.summary,
    start_url: "/",
    display: "standalone",
    background_color: "#04141c",
    theme_color: "#04141c",
    icons: [
      { src: "/favicon.svg", sizes: "any", type: "image/svg+xml" },
      { src: "/icon-192.png", sizes: "192x192", type: "image/png" },
      { src: "/icon-512.png", sizes: "512x512", type: "image/png" },
      { src: "/icon-maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
