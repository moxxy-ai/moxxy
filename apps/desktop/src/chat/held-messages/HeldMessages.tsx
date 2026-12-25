import { useChatsHoldingMessages } from '@moxxy/client-core';
import { useReleaseWhenReady } from './useReleaseWhenReady';

/**
 * Sends the messages written while their chats were starting. Mounted once by
 * the app shell, not by the chat on screen: a person may write in one chat and
 * open another before the first is ready.
 */
export function HeldMessages(): JSX.Element {
  return (
    <>
      {useChatsHoldingMessages().map((workspaceId) => (
        <HeldChat key={workspaceId} workspaceId={workspaceId} />
      ))}
    </>
  );
}

function HeldChat({ workspaceId }: { readonly workspaceId: string }): null {
  useReleaseWhenReady(workspaceId);
  return null;
}
