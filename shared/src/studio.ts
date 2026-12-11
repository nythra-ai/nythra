/** Studio (phase 11): Design Review results. Shared by the API and the web app. */

export type ReviewDimensionId = "concept" | "hierarchy" | "typography" | "color" | "usability" | "craft";

export type ReviewDimension = { id: ReviewDimensionId; name: string; weight: number; score: number; reason: string };
export type ReviewPoint = { point: string; where: string; why?: string };

export type DesignReview = {
  /** 0–100, the weighted average of the dimension scores (computed by code, not by the model). */
  overall: number;
  summary: string;
  dimensions: ReviewDimension[];
  keep: ReviewPoint[];
  fix: ReviewPoint[];
  quickWins: ReviewPoint[];
  /** What the model could not judge from the screenshot. */
  uncertain: string[];
  model: string;
  modelLabel: string;
};
