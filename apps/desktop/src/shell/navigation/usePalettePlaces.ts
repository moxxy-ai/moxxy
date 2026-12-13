import { useMemo } from 'react';
import { desksStore, useChannels, useDesks } from '@moxxy/client-core';
import { promptNewSession } from '../workspace-sidebar/new-session-prompt';
import { chordLabel } from '@/hotkeys/chordLabel';
import { listDesktopApps } from '../../apps/registry';
import type { PalettePlace } from '../../chat/command-palette/CommandPalette';
import { DESTINATIONS } from './destinations';
import { STATIC_PLACES, appPlace, channelPlace, type Place } from './places';
import { useShellNav } from './ShellNav';

const NONE: ReadonlyArray<PalettePlace> = [];

/**
 * Everything the palette can take a person to: the views, what is inside
 * them, and the channels and apps this install has. Empty outside the shell.
 */
export function usePalettePlaces(): {
  readonly places: ReadonlyArray<PalettePlace>;
  readonly onPlace: ((place: PalettePlace) => void) | undefined;
} {
  const nav = useShellNav();
  const channels = useChannels().list;
  const chats = useWorkspaceChatPlaces();
  const places = useMemo(() => {
    if (!nav) return NONE;
    return [
      ...chats,
      ...STATIC_PLACES,
      ...channels.map((channel) => channelPlace(channel.descriptor)),
      ...listDesktopApps().map(appPlace),
    ].map((place): PalettePlace => {
      const chord = place.top ? DESTINATIONS.find((d) => d.id === place.target.destination)?.chord : undefined;
      return {
        ...place,
        disabled: nav.isDisabled(place.target.destination),
        ...(chord ? { hint: chordLabel(chord) } : {}),
      };
    });
  }, [nav, channels, chats]);
  return {
    places,
    onPlace: nav
      ? (place) => {
          nav.open(place.target);
          place.run?.();
        }
      : undefined,
  };
}

/** The other chats of the workspace on screen, by `#name`, and a new session in it. */
function useWorkspaceChatPlaces(): ReadonlyArray<Place & { readonly run: () => void }> {
  const { desks, activeId } = useDesks();
  return useMemo(() => {
    const desk = desks.find((d) => d.id === activeId);
    if (!desk) return [];
    const others = desk.sessions.filter((s) => s.id !== desk.activeSessionId);
    return [
      {
        id: `new-session/${desk.id}`,
        label: 'New session',
        trail: desk.name,
        icon: 'plus' as const,
        keywords: ['chat', 'new chat', 'create'],
        target: { destination: 'chat' as const },
        run: () => promptNewSession(desk.id),
      },
      ...others.map((session) => ({
        id: `chat/${session.id}`,
        label: `#${session.name}`,
        trail: desk.name,
        icon: 'chat' as const,
        keywords: [session.name, 'chat'],
        target: { destination: 'chat' as const },
        run: () => void desksStore.setActiveSession(session.id).catch(() => undefined),
      })),
    ];
  }, [desks, activeId]);
}
