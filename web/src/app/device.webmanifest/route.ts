import { brandColors, brandName, brandProps } from "@/lib/brand";
import { appIcons } from "@/lib/appIcons";

// "Install to home screen" for the Staff Device app (the Sunmi handhelds): its own icon, opens full screen on /device.
export function GET() {
  const name = `${brandName()} Staff Device`;
  const { bg } = brandColors();
  const icon = appIcons(brandProps().slug);
  return Response.json(
    {
      name,
      short_name: `${brandName()} Device`,
      start_url: "/device",
      scope: "/device",
      display: "fullscreen",
      orientation: "portrait",
      background_color: bg,
      theme_color: bg,
      icons: [
        { src: icon.i192, sizes: "192x192", type: "image/png" },
        { src: icon.i512, sizes: "512x512", type: "image/png" },
      ],
    },
    { headers: { "content-type": "application/manifest+json" } },
  );
}
