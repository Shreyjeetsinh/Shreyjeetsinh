import { classify, isUrgent } from "./topics";
import type { User } from "./users";

export type Line = { from: "user" | "assistant"; text: string };

export type Ticket = {
  number: string;
  createdAt: string;
  subject: string;
  topic: string;
  assignee: string;
  priority: "Normal" | "Urgent";
  requester: { name: string; role: string; company: string };
  conversation: Line[];
};

export function buildTicket(conversation: Line[], user: User, now = new Date()): Ticket {
  const asked = conversation.filter((l) => l.from === "user").map((l) => l.text);
  // The latest question that isn't just "let me talk to someone" says what the ticket is about.
  const subject = asked.findLast((q) => !/\b(human|person|agent|someone|support team)\b/i.test(q)) ?? asked.at(-1) ?? "Help request";
  const topic = classify(subject);
  return {
    number: `T-${String(now.getTime()).slice(-6)}`,
    createdAt: now.toISOString(),
    subject,
    topic: topic.name,
    assignee: topic.assignee,
    priority: asked.some(isUrgent) ? "Urgent" : "Normal",
    requester: { name: user.name, role: user.role, company: user.company },
    conversation,
  };
}
