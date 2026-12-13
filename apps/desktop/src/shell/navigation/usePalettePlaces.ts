import { useMemo } from 'react';
import { chatMentionsStore, desksStore, useChannels, useDesks } from '@moxxy/client-core';
import { openChatContext } from '../../chat/composer/useComposerContexts';
import { promptNewSession } from '../workspace-sidebar/new-session-prompt';
import { openSharedWorkView } from '../shared-work/shared-work-view';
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

/** The other chats of the workspace on screen, by `#name`, a new session in it, and its shared work. */
function useWorkspaceChatPlaces(): ReadonlyArray<Place & { readonly run: () => void }> {
  const { desks, activeId } = useDesks();
  return useMemo(() => {
    const desk = desks.find((d) => d.id === activeId);
    if (!desk) return [];
    const recipient = desk.activeSessionId;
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
      {
        id: `shared-work/${desk.id}`,
        label: 'Shared work',
        trail: desk.name,
        icon: 'grid' as const,
        keywords: ['work', 'steps', 'chats', 'together', 'wspólna praca'],
        target: { destination: 'chat' as const },
        run: () => openSharedWorkView(desk.id),
      },
      ...others.flatMap((session) => recipient ? [
        {
          id: `join/${session.id}`,
          label: `Join #${session.name}`,
          trail: session.model ?? desk.name,
          icon: 'chat' as const,
          keywords: ['join chats', 'dołącz czaty', session.name],
          target: { destination: 'chat' as const },
          run: () => chatMentionsStore.add(recipient, { sessionId: session.id, name: session.name, joined: true }),
        },
        {
          id: `context/${session.id}`,
          label: `Use context from #${session.name}`,
          trail: session.model ?? desk.name,
          icon: 'attach' as const,
          keywords: ['context', 'kontekst', session.name],
          target: { destination: 'chat' as const },
          run: () => openChatContext(recipient, session.id),
        },
      ] : []),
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
