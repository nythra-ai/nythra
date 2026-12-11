/** "Report a problem": what people can report, shared by the form and the admin panel. */
export const REPORT_KINDS = {
  security: "A security problem in Nythra",
  "shared-link": "A shared link that is abusive or illegal",
  answer: "A harmful or badly wrong answer",
  broken: "Something does not work",
  other: "Something else",
} as const;

export type ReportKind = keyof typeof REPORT_KINDS;

export const REPORT_LIMITS = { detailsMin: 20, detailsMax: 4000, urlMax: 2000, contactMax: 200, perHour: 5 } as const;

export type AdminReport = {
  id: string;
  kind: ReportKind;
  url: string | null;
  details: string;
  contact: string | null;
  createdAt: string;
  handledAt: string | null;
};
