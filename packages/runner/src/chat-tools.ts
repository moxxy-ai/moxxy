import { defineTool, z, type ChatMessageDisplay, type SharedWorkDisplay, type ToolDef } from '@moxxy/sdk';
import type { ChatsAnswer, ShareWorkStep } from './protocol.js';

/** Hands a chat tool's call to the client that delivers between chats. */
export interface ChatToolsBridge {
  list(): Promise<ChatsAnswer>;
  message(chat: string, message: string): Promise<ChatsAnswer>;
  shareWork(title: string, steps: ReadonlyArray<ShareWorkStep>, outcome?: 'decision'): Promise<ChatsAnswer>;
}

/**
 * The tools a chat uses to talk to the other chats of its workspace. The
 * runner sees only its own chat, so it asks the attached desktop, which knows
 * the workspace, checks it, and delivers.
 */
export function chatTools(bridge: ChatToolsBridge): ReadonlyArray<ToolDef> {
  return [
    defineTool({
      name: 'list_chats',
      description:
        'List the other chats of this workspace you can write to with message_chat: ' +
        'their id, name and whether they are busy. Each chat is another agent with its own context.',
      inputSchema: z.object({}),
      permission: { action: 'allow' },
      handler: async () => (await bridge.list()).text,
    }),
    defineTool({
      name: 'message_chat',
      description:
        'Send a message to another chat of this workspace, as you would write to a colleague. ' +
        'It returns at once; the other chat works on it in its own turn and its final answer ' +
        'comes back to you as a new message. Use the chat id from list_chats, or the name the ' +
        'person wrote after # when only one chat has it. Ask that chat directly for context ' +
        'from an earlier discussion. If asked to collaborate until done, review each result ' +
        'and send the next concrete step to the same id until complete or blocked.',
      inputSchema: z.object({
        chat: z.string().min(1).max(256).describe('The chat id, or its exact name.'),
        message: z.string().min(1).max(20_000).describe('What you write to that chat.'),
      }),
      permission: { action: 'allow' },
      handler: async ({ chat, message }) => {
        const answer = await bridge.message(chat, message);
        if (!answer.delivered) return answer.text;
        const { messageId, chatId, chatName, queued } = answer.delivered;
        const display: ChatMessageDisplay = {
          kind: 'chat-message',
          messageId,
          chatId,
          chatName,
          message,
          delivery: queued ? 'queued' : 'sent',
        };
        return { forModel: answer.text, display };
      },
    }),
    defineTool({
      name: 'share_work',
      description:
        'Split a task into steps that other chats of this workspace do, while you lead it. ' +
        'Each step goes to its chat as a message once the steps it needs are done, with their results; ' +
        'when every step is done you get all results in one message and give the person the outcome. ' +
        'Give a step a chat when the person named one for it (then set chosenByPerson) or when you know ' +
        'which chat fits; leave chat out to let Moxxy spread the steps over the chats the person pointed to. ' +
        'For a joint decision set outcome to decision, one independent step per distinct reviewer, no dependencies. ' +
        'The reviewers first give positions, then evaluate the proposal you draft in a separate text-only turn. ' +
        'The person sees the work as a card and can change, retry or stop steps.',
      inputSchema: z.object({
        outcome: z.literal('decision').optional().describe('Only for reaching agreement. Omit to collect results.'),
        title: z.string().min(1).max(200).describe('A few words naming the whole work.'),
        steps: z
          .array(
            z.object({
              title: z.string().min(1).max(2000).describe('What the chat should do in this step.'),
              why: z.string().max(1000).optional().describe('Why this chat does it, in a few words.'),
              chat: z.string().min(1).max(256).optional().describe('The chat id, or its exact name.'),
              chosenByPerson: z.boolean().optional().describe('True when the person named this chat for this step.'),
              after: z
                .array(z.number().int().min(1).max(12))
                .max(12)
                .optional()
                .describe('Numbers (from 1) of earlier steps whose results this step needs.'),
            }),
          )
          .min(1)
          .max(12),
      }),
      permission: { action: 'allow' },
      handler: async ({ title, steps, outcome }) => {
        const answer = await bridge.shareWork(title, steps, outcome);
        if (!answer.work) return answer.text;
        const display: SharedWorkDisplay = { kind: 'shared-work', ...answer.work };
        return { forModel: answer.text, display };
      },
    }),
  ];
}
