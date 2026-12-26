import { useMemo, useSyncExternalStore } from 'react';
import { AutoApproveSwitch } from '@moxxy/channel-kit';
import { autoApproveSwitch, type ClientSession as Session } from '@moxxy/sdk';

/**
 * Whether the conversation's tool calls run without asking, and the switch for
 * it. Re-renders when that changes, whoever changed it: this window, another
 * client, or the agent's own setup Moxxy took on.
 */
export function useAutoApprove(session: Session): readonly [enabled: boolean, autoApprove: AutoApproveSwitch] {
  const { autoApprove, read, subscribe } = useMemo(() => follow(session), [session]);
  return [useSyncExternalStore(subscribe, read), autoApprove];
}

function follow(session: Session) {
  const autoApprove = new AutoApproveSwitch(() => session);
  return {
    autoApprove,
    // Read again on every render as well: a flag of this window's own (an older
    // runner) and a wiped log announce nothing.
    read: () => autoApprove.enabled,
    // The event tells of a switch in a session of this process. Behind a runner
    // the new state comes only with the info that follows the event.
    subscribe: (changed: () => void) => {
      const stopLog = session.log.subscribe((event) => {
        if (autoApproveSwitch(event) !== null) changed();
      });
      const stopInfo = session.onInfoChanged?.(changed);
      return () => {
        stopLog();
        stopInfo?.();
      };
    },
  };
}
