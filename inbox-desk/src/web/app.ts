import type { Fault, System } from "../core/pretend.ts";
import { slotLabel } from "../core/slots.ts";
import type { Email, Item, Step } from "../core/types.ts";
import type { Client, State } from "./client.ts";

const $ = (id: string) => document.getElementById(id)!;
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const FAULTS: Record<string, { label: string; system: System; type: Fault; step: Step["name"] }> = {
  linearOff: { label: "Linear is down", system: "linear", type: "offline", step: "task" },
  linearLost: { label: "Linear saves the task, then goes silent", system: "linear", type: "lost", step: "task" },
  mailLost: { label: "The reply is sent, then the mail server goes silent", system: "mail", type: "lost", step: "reply" },
};
const STATUS = { waiting: "Needs you", running: "Working", stopped: "Stopped", done: "Done", rejected: "Turned down" };

export async function start(client: Client) {
  let s: State = await client.state();
  let open = s.emails[0]!.id;
  let note = "";
  let busy = false;
  const drafts = new Map<string, { reply?: string; slot?: string; fault?: string }>();
  const draft = (id: string) => drafts.get(id) ?? drafts.set(id, {}).get(id)!;
  const itemOf = (id: string) => s.items.find((i) => i.emailId === id);

  const marked = (email: Email, item?: Item) => {
    // Overlapping quotes are merged first, so the tags can't cross.
    const spans = (item?.plan.facts ?? [])
      .map((f) => ({ a: email.body.indexOf(f.quote), n: f.quote.length }))
      .filter((x) => x.a >= 0)
      .sort((x, y) => x.a - y.a)
      .reduce<[number, number][]>((out, { a, n }) => {
        const last = out.at(-1);
        if (last && a <= last[1]) last[1] = Math.max(last[1], a + n);
        else out.push([a, a + n]);
        return out;
      }, []);
    let at = 0;
    return spans.map(([a, b]) => { const h = esc(email.body.slice(at, a)) + `<mark>${esc(email.body.slice(a, b))}</mark>`; at = b; return h; }).join("") + esc(email.body.slice(at));
  };

  const STEP = {
    contact: (i: Item) => `Add ${i.plan.contact!.firstName} ${i.plan.contact!.lastName} to Twenty`,
    visit: (i: Item) => `Hold ${slotLabel(draft(i.emailId).slot ?? i.plan.slot!)} for a visit`,
    task: (i: Item) => `Linear task: ${i.plan.task!.title}`,
    reply: () => "Send this reply",
  };

  const steps = (i: Item) =>
    `<ol class="steps">${i.steps.map((x) => `<li class="${x.done ? "ok" : x.tried ? "bad" : ""}"><b>${esc(STEP[x.name](i))}</b>${x.done ? `<span>${esc(x.name === "contact" ? (x.note ?? "Added") : [x.ref, x.note].filter(Boolean).join(". "))}</span>` : x.tried ? "<span>Not confirmed</span>" : ""}</li>`).join("")}</ol>`;

  function plan(i?: Item) {
    if (!i) return `<p class="quiet">No plan yet. It appears here when the agent sends one.</p>`;
    const { plan: p, status } = i;
    const d = draft(i.emailId);
    const waiting = status === "waiting";
    const slots = [...new Set([...s.free.map((f) => f.start), d.slot ?? p.slot ?? ""])].filter(Boolean).sort();
    const faults = Object.entries(FAULTS).filter(([, f]) => i.steps.some((x) => x.name === f.step));
    return `
      <p class="sum">${esc(p.summary)}</p>
      ${p.forOwner ? `<p class="owner"><b>This one is yours.</b> ${esc(p.forOwner)}</p>` : ""}
      ${i.warnings.map((w) => `<p class="warn">${esc(w)}</p>`).join("")}
      <dl>${p.facts.map((f) => `<div><dt>${esc(f.label)}</dt><dd>${esc(f.value)}</dd></div>`).join("")}</dl>
      ${i.steps.length ? `<h3>${status === "done" ? "What was done" : status === "rejected" ? "Turned down, so none of this happened" : "If you approve"}</h3>${steps(i)}` : ""}
      ${waiting && p.slot ? `<label for="slot">Visit time</label><select id="slot">${slots.map((x) => `<option value="${x}" ${x === (d.slot ?? p.slot) ? "selected" : ""}>${slotLabel(x)}${s.free.some((f) => f.start === x) ? "" : " (taken)"}</option>`).join("")}</select>` : ""}
      ${p.reply && status !== "rejected" ? `<label for="reply">Reply to ${esc(s.emails.find((e) => e.id === i.emailId)!.from.email)}</label><textarea id="reply" rows="10" ${waiting ? "" : "readonly"}>${esc(d.reply ?? p.reply)}</textarea>` : ""}
      ${i.error || note ? `<p class="err" role="alert">${esc(note || i.error!)}${status === "stopped" ? ". Nothing after this step has run." : ""}</p>` : ""}
      ${waiting && faults.length ? `<label for="fault">Break something on purpose</label><select id="fault"><option value="">Everything works</option>${faults.map(([k, f]) => `<option value="${k}" ${d.fault === k ? "selected" : ""}>${f.label}</option>`).join("")}</select>` : ""}
      ${waiting ? `<div class="go"><button id="yes" ${busy ? "disabled" : ""}>${i.steps.length ? "Approve" : "File it"}</button><button id="no" class="plain" ${busy ? "disabled" : ""}>Turn down</button></div>` : ""}
      ${status === "stopped" ? `<div class="go"><button id="yes" ${busy ? "disabled" : ""}>Try again</button></div>` : ""}`;
  }

  const list = (rows: string[], none: string) => (rows.length ? `<ul>${rows.join("")}</ul>` : `<p class="quiet">${none}</p>`);

  function draw(focus?: string) {
    const email = s.emails.find((e) => e.id === open)!;
    const item = itemOf(open);
    const left = s.items.filter((i) => i.status === "waiting" || i.status === "stopped").length;
    $("count").textContent = `${left} of ${s.emails.length} emails need you`;
    $("inbox").innerHTML = s.emails.map((e) => { const i = itemOf(e.id); return `<button id="m-${e.id}" data-id="${e.id}" ${e.id === open ? 'aria-current="true"' : ""}><b>${esc(e.from.name)}</b><span class="st ${i?.status ?? "none"}">${i ? (i.status === "waiting" && i.plan.kind === "complaint" ? "Complaint" : i.status === "waiting" && i.plan.kind === "payment change" ? "Payment" : STATUS[i.status]) : "No plan"}</span><span>${esc(e.subject)}</span></button>`; }).join("");
    $("mail").innerHTML = `<h2>${esc(email.subject)}</h2><p class="quiet">${esc(email.from.name)}, ${esc(email.from.email)}, ${email.received}</p><div class="body">${marked(email, item)}</div>${item ? '<p class="quiet">Marked words are the ones the plan relies on.</p>' : ""}`;
    $("plan").innerHTML = plan(item);
    const w = s.world;
    $("people").innerHTML = list(w.people.map((p) => `<li class="${p.fresh ? "new" : ""}">${esc(`${p.name.firstName} ${p.name.lastName}`)}<span>${esc(p.emails.primaryEmail)}</span></li>`), "");
    $("issues").innerHTML = list(w.issues.map((i) => `<li class="new">${esc(i.title)}<span>${i.identifier}</span></li>`), "No tasks yet");
    $("events").innerHTML = list(w.events.map((e) => `<li class="new">${esc(e.title)}<span>${slotLabel(e.start)}</span></li>`), "No visits held yet");
    $("sent").innerHTML = list(w.sent.map((m) => `<li class="new">${esc(m.subject)}<span>${esc(m.to)}</span></li>`), "Nothing sent yet");
    if (focus) document.getElementById(focus)?.focus();
  }

  const act = async (work: () => Promise<Item>) => {
    if (busy) return;
    busy = true;
    note = "";
    draw();
    try {
      await work();
    } catch (e) {
      note = e instanceof Error ? e.message : String(e);
    }
    s = await client.state();
    busy = false;
    draw(document.getElementById("yes") ? "yes" : `m-${open}`);
  };

  document.addEventListener("click", (ev) => {
    const b = (ev.target as HTMLElement).closest("button");
    if (!b) return;
    const d = draft(open);
    if (b.dataset.id) {
      open = b.dataset.id;
      note = "";
      draw(b.id);
      if (innerWidth < 900) $("mail").scrollIntoView();
    } else if (b.id === "yes") {
      const f = d.fault ? FAULTS[d.fault] : undefined;
      d.fault = undefined;
      void act(() => client.approve(open, { reply: d.reply, slot: d.slot, ...(f && { fault: { system: f.system, type: f.type } }) }));
    } else if (b.id === "no") void act(() => client.reject(open));
    else if (b.id === "reset")
      void client.reset!().then(async () => {
        drafts.clear();
        note = "";
        s = await client.state();
        draw("reset");
      });
  });
  document.addEventListener("input", (ev) => {
    const el = ev.target as HTMLInputElement;
    const d = draft(open);
    if (el.id === "reply") d.reply = el.value;
    if (el.id === "fault") d.fault = el.value;
    if (el.id === "slot") {
      // The time in the reply follows the time being held.
      const p = itemOf(open)!.plan;
      d.reply = (d.reply ?? p.reply!).replaceAll(slotLabel(d.slot ?? p.slot!), slotLabel(el.value));
      d.slot = el.value;
      note = "";
      draw("slot");
    }
  });
  $("reset").hidden = !client.reset;
  $("how").textContent = client.live ? "Live: plans come from the agent connected over MCP. Everything else is sample data." : "Sample data. Claude wrote these plans while the demo was built, and they're replayed here. The checks and steps run live in your browser.";
  draw();
  if (client.live)
    setInterval(async () => {
      const typing = ["reply", "slot", "fault"].includes(document.activeElement?.id ?? "");
      const next = await client.state().catch(() => undefined);
      if (!next || busy || typing || JSON.stringify(next) === JSON.stringify(s)) return;
      s = next;
      draw(document.activeElement?.id);
    }, 1500);
}
