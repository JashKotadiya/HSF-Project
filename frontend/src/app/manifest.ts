import type { MetadataRoute } from "next";

// Lets iPhone/iPad users add HSF to the Home Screen, which Safari requires for web push.
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Human Service Forum",
    short_name: "HSF",
    start_url: "/",
    display: "standalone",
    background_color: "#F1F3FA",
    theme_color: "#114160",
  };
}