import type { Metadata } from "next";

export const siteOrigin = "https://anacode.pages.dev";
export const siteName = "AnaCode";
export const homeTitle = "AnaCode - Practice electronics by designing circuits";
export const homeDescription = "Practice analog circuit design, simulate schematics in your browser, and solve Verilog and SystemVerilog problems with testbenches and waveforms.";
export const siteIcon = { url: "/favicon.png", type: "image/png", width: 192, height: 192 };

const previewImage = {
  url: `${siteOrigin}/og.png`,
  width: 1536,
  height: 1024,
  type: "image/png",
  alt: "AnaCode schematic and oscilloscope waveform",
};

export function publicPageMetadata(path: string, title: string, description: string): Metadata {
  const url = new URL(path, siteOrigin);
  const previewTitle = path === "/" ? title : `${title} | ${siteName}`;
  return {
    title: path === "/" ? { absolute: title } : title,
    description,
    alternates: { canonical: url },
    openGraph: { type: "website", siteName, url, title: previewTitle, description, images: [previewImage] },
    twitter: { card: "summary_large_image", title: previewTitle, description, images: [previewImage] },
  };
}
