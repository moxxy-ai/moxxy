import { defineTool, z, type ChatMessageDisplay, type ToolDef } from '@moxxy/sdk';
import type { ChatsAnswer } from './protocol.js';

/** Hands a chat tool's call to the client that delivers between chats. */
export interface ChatToolsBridge {
  list(): Promise<ChatsAnswer>;
  message(chat: string, message: string): Promise<ChatsAnswer>;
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
        'person wrote after # when only one chat has it. To ask a follow-up, send another message.',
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
  ];
}
