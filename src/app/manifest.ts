import type { MetadataRoute } from "next";
export default function manifest(): MetadataRoute.Manifest {
  return { name: "MedPath: store and lab", short_name: "MedPath", start_url: "/", display: "standalone", background_color: "#f4f8fb", theme_color: "#0f5c8c",
    icons: [...[192, 512].map((s) => ({ src: `/icon-${s}.png`, sizes: `${s}x${s}`, type: "image/png", purpose: "any" as const })), { src: "/icon-maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" }],
    shortcuts: [{ name: "New bill", url: "/billing" }, { name: "New lab booking", url: "/lab/new" }] };
}
