export type Email = { id: string; from: { name: string; email: string }; subject: string; body: string; received: string };

export const KINDS = ["enquiry", "complaint", "payment change", "other"] as const;
export type Kind = (typeof KINDS)[number];

/** Something the agent claims the email says, with the words that say it. */
export type Fact = { label: string; value: string; quote: string };

/** What the agent proposes. It has no recipient field: replies only ever go to the sender. */
export type Plan = {
  emailId: string;
  kind: Kind;
  summary: string;
  facts: Fact[];
  contact?: { firstName: string; lastName: string; phone?: string };
  slot?: string;
  task?: { title: string; description: string };
  reply?: string;
  /** Why a person has to deal with this one. */
  forOwner?: string;
};

export type StepName = "contact" | "task" | "visit" | "reply";
/** `key` is saved before the first attempt, so a retry can ask whether that attempt got through. */
export type Step = { name: StepName; key: string; tried: boolean; done: boolean; ref?: string; note?: string };

export type Status = "waiting" | "running" | "stopped" | "done" | "rejected";
export type Item = { emailId: string; plan: Plan; status: Status; steps: Step[]; warnings: string[]; error?: string };

export type Slot = { start: string; label: string };
