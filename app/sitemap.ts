import type { MetadataRoute } from "next";
import { liveChallenges } from "../lib/challenges";
import { HDL_CHALLENGES } from "../lib/hdl-challenges";
import { siteOrigin } from "../lib/site-metadata";

export default function sitemap(): MetadataRoute.Sitemap {
  const paths = [
    "/", "/problems", "/learn", "/lab", "/hdl", "/hdl/lab", "/leaderboard", "/about", "/contribute", "/contribute/guide",
    ...liveChallenges.map(({ slug }) => `/problems/${slug}`),
    ...HDL_CHALLENGES.map(({ slug }) => `/hdl/${slug}`),
  ];
  return paths.map(path => ({ url: new URL(path, siteOrigin).href }));
}
