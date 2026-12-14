import { chatMessageOfCall, formatElapsed, incomingChatMessage } from '@moxxy/chat-model';
import type { RenderNode } from '@moxxy/client-core';
import { eventOf, isReceipt, type ChatGroup, type Peer } from './team-updates';

export interface Report {
  readonly introduction: string;
  readonly excerpt?: { readonly time: string; readonly text: string };
  readonly sections: readonly { title: string; body: string }[];
}

/** A timed script can preview the last quoted line without inventing a summary. */
function timedExcerpt(body: string) {
  const shot = [...body.matchAll(/^[-*] \*\*(\d+[–-]\d+ ?s):\*\* (.+)$/gm)].at(-1);
  if (!shot) return;
  const [, time, line] = shot;
  if (!time || !line) return;
  const quote = [...line.matchAll(/[„“"]([^“”"\n]{1,180})[”"]/gu)].at(-1);
  const text = quote?.[1];
  return text ? { time, text } : undefined;
}

/** Split only self-contained Markdown sections. Code and reference links need the complete document. */
export function readReport(text: string): Report | undefined {
  if (!/^#{1,3} |^\*\*/.test(text) || /^(?:[ \t]*\x60\x60\x60|[ \t]*~~~|[ \t]*\[.+?\]:)/m.test(text)) return;
  const parts = text.split(/\n(?=###? [^\n]+\n|\*\*[^*\n]+\*\*[ \t]*\r?\n)/);
  const introduction = parts.shift();
  if (!introduction?.trim() || !parts.length) return;
  const sections = parts.map((part) => {
    const end = part.indexOf('\n');
    return { title: part.slice(0, end).trim().replace(/^###? |^\*\*|\*\*$/g, ''), body: part.slice(end + 1).trim() };
  });
  if (sections.some(({ title, body }) => !title || !body)) return;
  const excerpt = sections.map((section) => timedExcerpt(section.body)).find(Boolean);
  return { introduction, sections, ...(excerpt ? { excerpt } : {}) };
}

/** Never fold a live step, approval, failed call, mode card or unrelated turn into the report. */
export function teamReports(nodes: readonly RenderNode[], outcomes: ReadonlyMap<string, unknown>) {
  const reports = new Map<RenderNode, Report>();
  const groups: ChatGroup[] = [];
  let root: string | undefined;
  let started = 0;
  let received = false;
  let sentThisTurn = false;
  const peers = new Map<string, Peer>();
  const sent = new Map<string, string>();
  let members: RenderNode[] = [];
  let report: RenderNode | undefined;
  function finish() {
    if (report && members.length && sent.size === 0) {
      const finished = eventOf(report)?.ts;
      const duration = finished && finished > started ? formatElapsed(finished - started) : undefined;
      groups.push({ label: 'Team activity', peers: [...peers.values()], members, ...(duration ? { duration } : {}) });
    }
    root = undefined;
    report = undefined;
    members = [];
    sent.clear();
    peers.clear();
    received = false;
  }
  for (const node of nodes) {
    const event = eventOf(node);
    if (event?.type === 'user_prompt') {
      sentThisTurn = false;
      const incoming = incomingChatMessage(event);
      const origin = event.origin?.chat;
      if (!incoming || incoming.workId || !root || origin?.conversationId !== root
        || (incoming.outcome && incoming.outcome !== 'answered')) {
        finish();
        if (!event.origin) {
          root = event.turnId;
          started = event.ts;
        }
        continue;
      }
      if (incoming.role === 'reply') {
        if (sent.get(incoming.messageId) !== incoming.chatId) {
          finish();
          continue;
        }
        sent.delete(incoming.messageId);
      }
      if (report && (incoming.role !== 'reply' || !isReceipt(event.text))) {
        finish();
        continue;
      }
      peers.set(incoming.chatId, incoming);
      received = true;
    } else if (!root) {
      continue;
    } else if (node.kind === 'block' && node.block.kind === 'tool-call') {
      const message = chatMessageOfCall(node.block);
      if (!message || report) {
        finish();
        continue;
      }
      sentThisTurn = true;
      peers.set(message.chatId, message);
      sent.set(message.messageId, message.chatId);
    } else if (event?.type === 'assistant_message' && !outcomes.has(event.id) && event.stopReason === 'end_turn') {
      const parsed = received && !sentThisTurn && !report ? readReport(event.content) : undefined;
      if (parsed) {
        report = node;
        reports.set(node, parsed);
        continue;
      }
      if (report && !isReceipt(event.content)) {
        finish();
        continue;
      }
    } else if (node.kind !== 'work' || node.active || node.nodes.some((step) => {
      const kind = eventOf(step)?.type;
      return kind !== 'reasoning_message' && kind !== 'assistant_message' && step.kind !== 'thinking';
    })) {
      finish();
      continue;
    }
    members.push(node);
  }
  finish();
  return { reports, groups };
}
