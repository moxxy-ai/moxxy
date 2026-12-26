import React from 'react';
import { Box, Text } from 'ink';
import { Border, Colors } from '../theme.js';
import { PromptInput, type PromptInputProps } from './PromptInput.js';
import type { VoicePhase } from '../session/use-voice-input.js';

export interface InputBoxProps extends PromptInputProps {
  /** Active model name (e.g. `claude-sonnet-4-6`). Bottom-right corner. */
  readonly model?: string;
  /** Approval mode badge text. Renders after the model. */
  readonly modeBadge?: string;
  /**
   * Auto-approve mode active. Paints the entire input chrome yellow
   * (border + an inset `AUTO-APPROVE` tab on the top edge) so the user can
   * never forget tool calls are being auto-allowed.
   */
  readonly yolo?: boolean;
  /**
   * Current voice-input phase. When `recording` or `transcribing`, the
   * box paints its border in the matching accent color and inlays a
   * pill on the top edge so the recording state is impossible to miss
   * while typing.
   */
  readonly voicePhase?: VoicePhase;
}

const YOLO_LABEL = ' AUTO-APPROVE ';
const VOICE_REC_LABEL = ' ● REC ';
const VOICE_TRANSCRIBE_LABEL = ' TRANSCRIBING ';
/** How many border dashes to keep between the label and the top-right
 *  corner — a single dash so the badge sits visually attached to the
 *  corner without touching it. */
const RIGHT_PAD = 1;

/**
 * Bordered wrapper around `PromptInput`. The square product-frame border lives here
 * (PromptInput stays borderless). When `yolo` is true, the standard
 * top edge is replaced with a hand-drawn row containing an inverse-
 * yellow auto-approve tab embedded in the border, mirroring the reference
 * design where the tab character-overlaps the border line.
 *
 * Voice phase takes priority over the standard border when the user is
 * actively recording or transcribing: the border + an inline pill turn
 * red (recording) or yellow (transcribing) so the state is visible
 * from across the screen.
 */
export const InputBox: React.FC<InputBoxProps> = ({ model, modeBadge, yolo, voicePhase, ...input }) => {
  if (voicePhase && voicePhase !== 'idle') {
    return <VoiceInputBox phase={voicePhase} model={model} modeBadge={modeBadge} {...input} />;
  }
  // One tree with auto-approve on and off: it may change while the person writes,
  // and a prompt in another tree would start over, empty.
  return (
    <Box flexDirection="column" width="100%">
      {yolo ? <TopEdge label={YOLO_LABEL} accent={Colors.busy} /> : null}
      <Box flexDirection="column" width="100%" {...(yolo ? borderBelowEdge(Colors.busy) : {})}>
        <PromptInput {...input} surface={!yolo} />
      </Box>
      {model || modeBadge ? <BottomBadge model={model} modeBadge={modeBadge} /> : null}
    </Box>
  );
};

const VoiceInputBox: React.FC<{ phase: Exclude<VoicePhase, 'idle'> } & Omit<InputBoxProps, 'voicePhase' | 'yolo'>> = ({
  phase,
  model,
  modeBadge,
  ...input
}) => {
  const isRecording = phase === 'recording';
  const accent = isRecording ? Colors.danger : Colors.busy;
  const label = isRecording ? VOICE_REC_LABEL : VOICE_TRANSCRIBE_LABEL;
  return (
    <Box flexDirection="column" width="100%">
      <TopEdge label={label} accent={accent} />
      <Box flexDirection="column" width="100%" {...borderBelowEdge(accent)}>
        <PromptInput {...input} />
      </Box>
      {model || modeBadge ? <BottomBadge model={model} modeBadge={modeBadge} /> : null}
    </Box>
  );
};

/**
 * The top edge is hand-drawn so the label can sit IN the border line. The rest
 * of the box uses Ink's normal border with the top edge disabled.
 */
const TopEdge: React.FC<{ label: string; accent: string }> = ({ label, accent }) => {
  const term = process.stdout.columns ?? 80;
  const innerWidth = Math.max(label.length + 4, term - 2);
  const dashesBefore = Math.max(1, innerWidth - label.length - RIGHT_PAD);
  return (
    <Box>
      <Text color={accent}>{'┌' + '─'.repeat(dashesBefore)}</Text>
      <Text backgroundColor={accent} color="black" bold>{label}</Text>
      <Text color={accent}>{'─'.repeat(RIGHT_PAD) + '┐'}</Text>
    </Box>
  );
};

const borderBelowEdge = (accent: string) => ({ borderStyle: Border.style, borderColor: accent, borderTop: false });

const BottomBadge: React.FC<{ model?: string; modeBadge?: string }> = ({ model, modeBadge }) => (
  <Box justifyContent="flex-end">
    <Text dimColor>
      {model ?? ''}
      {model && modeBadge ? ' · ' : ''}
      {modeBadge ?? ''}
    </Text>
  </Box>
);
