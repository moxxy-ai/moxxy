import React, { useCallback, useEffect, useRef } from 'react';
import { Box, useStdin } from 'ink';
import {
  BUILTIN_SLASH_COMMANDS,
  matchSlash,
  SlashSuggestions,
  type SlashCommand,
} from './SlashCommands.js';
import { BufferLines } from './prompt/BufferLines.js';
import type { ExternalInsert } from './prompt/external-insert.js';
import { reducer, type Action, type State } from './prompt/reducer.js';
import { parseInputChunk } from './prompt/parse-input.js';
import { createPromptField, type PromptField } from './prompt/prompt-field.js';
import { useFieldState } from './prompt/use-field-state.js';

/**
 * How long a lone ESC byte waits for the rest of an arrow or function key before
 * it counts as the Esc key.
 */
const LONE_ESC_MS = 50;

export interface PromptInputProps {
  readonly onSubmit: (value: string) => void;
  /** The words of the field, when they belong to the session. Its own when unset. */
  readonly field?: PromptField;
  readonly disabled?: boolean;
  readonly placeholder?: string;
  /**
   * Slash-command catalog the autocomplete dropdown searches against.
   * Defaults to BUILTIN_SLASH_COMMANDS — pass a custom list to extend.
   */
  readonly slashCommands?: ReadonlyArray<SlashCommand>;
  /**
   * Synchronous transform for bracketed-paste payloads. Receives the
   * full pasted text and returns the text actually inserted into the
   * buffer. Used to swap image file paths (drag-drop, "Copy as Path")
   * for `[Image #N]` placeholders while side-loading the bytes.
   */
  readonly onPasteText?: (text: string) => string;
  /**
   * Map of `Ctrl+<letter>` hotkeys to react to inside the input. Lets
   * the session wire force-send / drop / live-block toggle without
   * relying on Ink's `useInput`, which doesn't receive bytes once
   * PromptInput's raw-stdin listener flips the stream to flowing mode.
   * Keys are single lowercase letters; collisions with editor keys
   * (a/c/e/h/j/k/u/w/y) silently no-op.
   */
  readonly commandHotkeys?: Record<string, () => void>;
  /**
   * Shift+Tab handler. Wired to mode-cycling by the session — pressing
   * Shift+Tab in the input advances to the next registered mode. Routed
   * through the raw-stdin parser for the same reason as `commandHotkeys`.
   */
  readonly onShiftTab?: () => void;
  /** ↑ while no command list is open. */
  readonly onUp?: () => void;
  /** Esc, when the session takes it for something of its own. Unset, pressing it
   *  twice clears the field. */
  readonly onEscape?: () => void;
  /**
   * Ctrl+C handler. In raw mode the terminal hands us a literal `0x03` byte
   * rather than raising SIGINT, so the app exits itself. Wire this to graceful
   * teardown (Ink unmount + session/runner close) so a hard `process.exit`
   * doesn't orphan the runner socket / PTY. Defaults to `process.exit(0)`.
   */
  readonly onInterrupt?: () => void;
  readonly externalInsert?: ExternalInsert;
  /** Render the everyday composer as a padded, full-width transcript band. */
  readonly surface?: boolean;
}

/**
 * Rich text input with a movable cursor, word navigation, bracketed
 * paste, and an internal kill ring. Bypasses Ink's `useInput` and reads
 * raw escape sequences directly from `process.stdin` — gives us precise
 * control over arrow keys, Alt+arrow word jumps, Home/End, Ctrl-key
 * editing, and multi-byte paste payloads.
 *
 * Keybindings:
 *   Left / Right         move cursor one character
 *   Alt+Left / Alt+Right move cursor one word
 *   Ctrl+A / Ctrl+E      jump to line start / end (within current line)
 *   Home / End           same as Ctrl+A / Ctrl+E
 *   Backspace            delete char before cursor (incl. across newlines)
 *   Delete               delete char after cursor
 *   Alt+Backspace        delete word before cursor
 *   Ctrl+W               delete word before cursor (bash-style)
 *   Ctrl+K               kill text from cursor to end of line → kill ring
 *   Ctrl+U               kill text from line start to cursor → kill ring
 *   Ctrl+Y               yank kill ring at cursor
 *   Enter                submit
 *   Alt+Enter            insert newline
 *   Backslash + Enter    insert newline (legacy)
 *   Tab                  accept current slash suggestion
 *   Up / Down            navigate slash suggestions (when dropdown is open)
 *   Esc                  what the session takes it for (`onEscape`)
 *   Esc Esc              clear input
 *   Ctrl+C               exit process
 *   Paste                bracketed paste inserts the payload verbatim
 */
export const PromptInput: React.FC<PromptInputProps> = ({
  onSubmit,
  field: sessionField,
  disabled,
  placeholder,
  slashCommands = BUILTIN_SLASH_COMMANDS,
  onPasteText,
  commandHotkeys,
  onShiftTab,
  onUp,
  onEscape,
  onInterrupt,
  externalInsert,
  surface = false,
}) => {
  const [ownField] = React.useState(createPromptField);
  const field = sessionField ?? ownField;
  const state = useFieldState(field);
  const [slashCursor, setSlashCursor] = React.useState(0);

  // Refs so the data handler (registered once on mount) reads the
  // current callbacks without re-subscribing on every keystroke.
  const onSubmitRef = useRef(onSubmit);
  onSubmitRef.current = onSubmit;
  const disabledRef = useRef(disabled);
  disabledRef.current = disabled;

  const slashEligible = state.buffer.startsWith('/') && !state.buffer.includes('\n');
  const slashMatches: ReadonlyArray<SlashCommand> = slashEligible
    ? // No cap — the dropdown windows/scrolls the full match set itself.
      matchSlash(state.buffer, slashCommands, Number.MAX_SAFE_INTEGER)
    : [];
  const slashMatchesRef = useRef(slashMatches);
  slashMatchesRef.current = slashMatches;
  const slashCursorRef = useRef(slashCursor);
  slashCursorRef.current = slashCursor;

  // Dimmed autocomplete preview shown inline after the cursor: the rest
  // of the focused command's name plus its argument hint. Only while the
  // user is still typing the NAME (no whitespace yet), the cursor sits at
  // the buffer end, and the focused match's name actually extends what was
  // typed (skip alias-only matches, where a completion would read wrong).
  const ghostSuffix = ((): string => {
    if (!slashEligible || state.cursor !== state.buffer.length) return '';
    const needle = state.buffer.slice(1);
    if (needle === '' || /\s/.test(needle)) return '';
    const focused = slashMatches[Math.min(slashCursor, slashMatches.length - 1)];
    if (!focused || !focused.name.toLowerCase().startsWith(needle.toLowerCase())) return '';
    const restName = focused.name.slice(needle.length);
    const hint = focused.argumentHint ? ` ${focused.argumentHint}` : '';
    return restName + hint;
  })();

  const handleSubmit = useCallback(() => {
    const trimmed = field.get().buffer.trim();
    if (!trimmed) return;
    field.dispatch({ type: 'reset' });
    setSlashCursor(0);
    onSubmitRef.current(trimmed);
  }, [field]);

  const handleCancel = useCallback(() => {
    field.dispatch({ type: 'reset' });
    setSlashCursor(0);
  }, [field]);

  const handleSlashAccept = useCallback(() => {
    const matches = slashMatchesRef.current;
    if (matches.length === 0) return;
    const picked = matches[Math.min(slashCursorRef.current, matches.length - 1)];
    if (picked) {
      field.dispatch({ type: 'set', buffer: `/${picked.name}`, cursor: picked.name.length + 1 });
      setSlashCursor(0);
    }
  }, [field]);

  const onPasteTextRef = useRef(onPasteText);
  onPasteTextRef.current = onPasteText;
  const commandHotkeysRef = useRef(commandHotkeys);
  commandHotkeysRef.current = commandHotkeys;
  const onShiftTabRef = useRef(onShiftTab);
  onShiftTabRef.current = onShiftTab;
  const onUpRef = useRef(onUp);
  onUpRef.current = onUp;
  const onEscapeRef = useRef(onEscape);
  onEscapeRef.current = onEscape;
  const onInterruptRef = useRef(onInterrupt);
  onInterruptRef.current = onInterrupt;

  useEffect(() => field.insertOnce(externalInsert), [field, externalInsert]);

  const { stdin, setRawMode, isRawModeSupported } = useStdin();

  useEffect(() => {
    if (!isRawModeSupported) return;
    setRawMode(true);
    // Enable bracketed paste so multi-line clipboard payloads arrive as
    // a single delimited block — without this, terminals submit on the
    // first newline inside the pasted text.
    process.stdout.write('\x1b[?2004h');
    // Enable kitty keyboard protocol (level 1: disambiguate escape
    // codes). Lets terminals that support it (kitty, iTerm2, wezterm,
    // ghostty, alacritty…) encode Shift+Enter as `\x1b[13;2u` instead
    // of indistinguishable plain `\r`. Terminals that don't support it
    // ignore the escape silently — Shift+Enter will still submit (same
    // as before) in those, and users can use `\` + Enter as a fallback.
    process.stdout.write('\x1b[>1u');
    // Set both back, also when the process ends at once (Ctrl+C): the shell
    // that comes next would get keys it cannot read.
    const resetModes = (): void => {
      process.stdout.write('\x1b[?2004l\x1b[<u');
    };
    process.once('exit', resetModes);

    let remainder = '';
    let loneEsc: ReturnType<typeof setTimeout> | undefined;
    let escapedOnce = false;
    const handleEscape = (): void => {
      const taken = onEscapeRef.current;
      if (taken) taken();
      else if (escapedOnce) handleCancel();
      escapedOnce = !taken && !escapedOnce;
    };
    const parseCtx: Parameters<typeof parseInputChunk>[1] = {
      inPaste: false,
      pasteAccum: { text: '' },
      dispatch: field.dispatch,
      onSubmit: handleSubmit,
      onCancel: handleCancel,
      onEscape: handleEscape,
      onSlashUp: () => setSlashCursor((c) => Math.max(0, c - 1)),
      onSlashDown: () => setSlashCursor((c) => Math.min(slashMatchesRef.current.length - 1, c + 1)),
      onSlashAccept: handleSlashAccept,
      onShiftTab: () => onShiftTabRef.current?.(),
      onUp: () => onUpRef.current?.(),
      onInterrupt: () => {
        const fn = onInterruptRef.current;
        if (fn) fn();
        else process.exit(0);
      },
      onPasteText: (text: string) => onPasteTextRef.current?.(text) ?? text,
      slashOpen: false,
      bufferRef: { current: { buffer: '', cursor: 0 } },
      commandHotkeys: commandHotkeysRef.current,
    };

    const onData = (data: Buffer): void => {
      clearTimeout(loneEsc);
      // Hard-dropping bytes while disabled strands an in-progress
      // bracketed paste: if `disabled` flips true after PASTE_START but
      // before PASTE_END, the end marker is never processed, the reducer
      // stays `inPaste: true`, and after re-enable every keystroke is
      // silently swallowed into pasteBuffer until a stray 201~ appears.
      // While disabled we therefore still feed the parser WHEN mid-paste
      // (so the end marker clears the paste) but suppress dispatching the
      // resulting buffer mutations — insert/submit must not fire during a
      // turn. Outside a paste we drop as before.
      if (disabledRef.current && !field.get().inPaste) return;
      // Snapshot canonical state at start of chunk, then mirror every
      // dispatched action locally so subsequent checks within this
      // chunk (e.g. "does buffer end with `\\` now?") see fresh state.
      // Two dispatches inside a non-React event aren't seen atomically
      // by later parser checks without this — the React reducer
      // applies them eventually but the parser's view stays stale.
      let local: State = { ...field.get() };
      const suppressed = disabledRef.current;
      const wrappedDispatch = (action: Action): void => {
        escapedOnce = false;
        // When draining a stranded paste while disabled, let only the
        // paste lifecycle through so the reducer's `inPaste` flag clears
        // — but rewrite the terminal `paste-end` to insert NOTHING so the
        // dropped-during-turn payload doesn't silently land in the buffer
        // once the input re-enables. All other mutations are skipped.
        const effective: Action =
          suppressed && action.type === 'paste-end' ? { type: 'paste-end', overrideText: '' } : action;
        local = reducer(local, effective);
        if (!suppressed || effective.type === 'paste-end' || effective.type === 'paste-start') {
          field.dispatch(effective);
        }
      };
      parseCtx.dispatch = wrappedDispatch;
      parseCtx.slashOpen = slashMatchesRef.current.length > 0;
      parseCtx.bufferRef = {
        get current(): { buffer: string; cursor: number } {
          return { buffer: local.buffer, cursor: local.cursor };
        },
      } as { current: { buffer: string; cursor: number } };
      parseCtx.inPaste = local.inPaste;
      // Refresh the hotkey map every chunk so React state captured by
      // the parent (e.g. queue actions whose closure changes on every
      // render) sees the latest references.
      parseCtx.commandHotkeys = commandHotkeysRef.current;
      const chunk = remainder + data.toString('utf8');
      remainder = parseInputChunk(chunk, parseCtx);
      if (remainder === '\x1b') {
        loneEsc = setTimeout(() => {
          remainder = '';
          handleEscape();
        }, LONE_ESC_MS);
      }
    };

    stdin.on('data', onData);
    return () => {
      stdin.off('data', onData);
      clearTimeout(loneEsc);
      // The rest of a paste goes to whatever took the field's place.
      if (field.get().inPaste) field.dispatch({ type: 'paste-end', overrideText: '' });
      process.off('exit', resetModes);
      resetModes();
      // Leave rawMode toggled — Ink owns the lifecycle; other
      // components might still need raw input.
    };
  }, [stdin, isRawModeSupported, setRawMode, field, handleSubmit, handleCancel, handleSlashAccept]);

  // Render: place an inverse-styled "cursor cell" at state.cursor.
  // Split buffer into before / atCursor / after segments, then walk
  // through each line so multi-line input renders correctly. The
  // rounded border is owned by `<InputBox>` so this stays borderless.
  // Slash suggestions render right above the buffer so they appear
  // inside the InputBox border, dropdown-style.
  return (
    <Box flexDirection="column">
      {slashMatches.length > 0 ? (
        <SlashSuggestions
          matches={slashMatches}
          cursor={Math.min(slashCursor, slashMatches.length - 1)}
        />
      ) : null}
      <BufferLines
        buffer={state.buffer}
        cursor={state.cursor}
        disabled={!!disabled}
        placeholder={placeholder}
        ghostSuffix={ghostSuffix}
        surface={surface}
      />
    </Box>
  );
};
