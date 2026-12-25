import { useEffect } from 'react';
import { UpdateScreen } from './UpdateScreen';
import { useUpdateScreen } from './useUpdateScreen';
import type { RunnerState } from './update-screen-model';

interface UpdateFlowProps {
  readonly runner: RunnerState;
  readonly onboarded: boolean;
  /** Whether the screen covers the window now. */
  readonly onCover?: (covering: boolean) => void;
}

/** Mounts the installer screen for as long as there is something to show. */
export function UpdateFlow({ onCover, ...state }: UpdateFlowProps): JSX.Element | null {
  const { model, ...handlers } = useUpdateScreen(state);
  const covering = model !== null;
  useEffect(() => onCover?.(covering), [covering, onCover]);
  if (!model) return null;
  return <UpdateScreen model={model} {...handlers} />;
}
