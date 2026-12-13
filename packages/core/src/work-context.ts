import { autoApproveSwitch, type EventLogReader, type MoxxyEvent, type TurnId } from '@moxxy/sdk';

/**
 * Keep the transcript intact. A participant sees the step and the material
 * sent with it. Its next ordinary turn resumes the personal conversation.
 * Seq addresses and the chat's approval preference stay shared.
 */
export function workContext(log: EventLogReader, turnId: TurnId): EventLogReader {
  const isolated = new Set<TurnId>();
  for (const prompt of log.ofType('user_prompt')) {
    const origin = prompt.origin;
    if (origin?.workId && (origin.kind === 'chat' || origin.analysis)) isolated.add(prompt.turnId);
  }
  if (!isolated.size) return log;
  const single = isolated.has(turnId);
  const visible = (event: MoxxyEvent) =>
    (single ? event.turnId === turnId : !isolated.has(event.turnId)) || autoApproveSwitch(event) !== null;
  return {
    get length() { return log.length; },
    at(seq) {
      const event = log.at(seq);
      return event && visible(event) ? event : undefined;
    },
    slice: (from, to) => log.slice(from, to).filter(visible),
    ofType: (type) => log.ofType(type).filter(visible),
    byTurn: (id) => log.byTurn(id).filter(visible),
    toJSON: () => log.toJSON().filter(visible),
  };
}
