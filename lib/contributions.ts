export const CONTRIBUTION_LIMITS = { title: 140, body: 8_000, source: 12_000 } as const;

export type ContributionKind = "question" | "solution";
export type ContributionTrack = "analog" | "hdl";
