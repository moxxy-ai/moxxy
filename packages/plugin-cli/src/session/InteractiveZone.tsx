import React from 'react';
import { Box } from 'ink';
import type { ClientSession as Session } from '@moxxy/sdk';
import { PermissionDialog } from '../components/PermissionDialog.js';
import { ApprovalDialog } from '../components/ApprovalDialog.js';
import { EnvShareDialog } from '../components/EnvShareDialog.js';
import { QuestionDialog } from '../components/QuestionDialog.js';
import { ProviderConnectDialog } from '../components/ProviderConnectDialog.js';
import { PluginSetupDialog } from '../components/PluginSetupDialog.js';
import { InputBox } from '../components/InputBox.js';
import { ListPicker } from '../components/ListPicker.js';
import { QueueView } from '../components/QueueView.js';
import type { SlashCommand } from '../components/SlashCommands.js';
import type { ExternalInsert } from '../components/prompt/external-insert.js';
import type { PromptField } from '../components/prompt/prompt-field.js';
import type { QueuedMessage } from './use-turn-runner.js';
import type { PendingApproval, PendingPermission, Picker } from './types.js';
import type { VoicePhase } from './use-voice-input.js';
import type { TuiQuestion } from './use-question.js';

interface InteractiveZoneProps {
  session: Session;
  pendingPermission: PendingPermission | null;
  pendingPermissionDepth: number;
  pendingApproval: PendingApproval | null;
  /** A Question the agent asked; shown once no approval is waiting. */
  question: TuiQuestion | null;
  picker: Picker;
  /** Post-install / /setup plugin-configuration dialog target. */
  pluginSetup: {
    packageName: string;
    spec: import('@moxxy/sdk').PluginSetupSpec;
  } | null;
  onPluginSetupFinish: (values: Readonly<Record<string, string | boolean>> | null) => void;
  /** Inline provider-connect dialog target (SessionView owns the state). */
  providerConnect: { providerId: string; modelId: string } | null;
  onProviderConnectSuccess: (note?: string) => void;
  onProviderConnectCancel: () => void;
  busy: boolean;
  voiceReady: boolean;
  voicePhase: VoicePhase;
  yolo: boolean;
  slashCommands: ReadonlyArray<SlashCommand>;
  /** Live queue contents for the always-visible QueueView. */
  queueMessages: ReadonlyArray<QueuedMessage>;
  /** Single-slot priority message set by Ctrl+T. */
  priorityMessage: QueuedMessage | null;
  /** The waiting message that is open in the input box. */
  editingMessage: QueuedMessage | null;
  /** ↑: open the first message that waits, then the next one. */
  onEditNext: () => void;
  onEditCancel: () => void;
  /** Ctrl+C in the input box: leave the terminal. */
  onInterrupt: () => void;
  /** The words of the input box, which outlive it while a dialog is in its place. */
  field: PromptField;
  /** Ctrl+<letter> hotkeys plumbed into the input editor (Ink's useInput
   *  can't see these once PromptInput holds stdin). */
  commandHotkeys: Record<string, () => void>;
  /** Cycle the active run mode from the prompt with Shift+Tab. */
  onShiftTab: () => void;
  externalInsert?: ExternalInsert;
  onPermissionDecide: (perm: PendingPermission, decision: import('@moxxy/sdk').PermissionDecision) => void;
  onApprovalDecide: (decision: import('@moxxy/sdk').ApprovalDecision) => void;
  onPickerSelect: (picker: NonNullable<Picker>, id: string) => void;
  onPickerCancel: () => void;
  onSubmit: (text: string) => void | Promise<void>;
  onPasteText: (text: string) => string;
}

/**
 * The bottom-of-screen interactive slot. Mutually exclusive: at most
 * one of permission dialog, approval dialog, question, picker, or input box is
 * rendered at a time. PromptInput's raw-mode stdin handler doesn't
 * react well to being mounted alongside dialogs that also useInput,
 * which is why the gating happens here at the boundary.
 */
export const InteractiveZone: React.FC<InteractiveZoneProps> = ({
  session,
  pendingPermission,
  pendingPermissionDepth,
  pendingApproval,
  question,
  picker,
  pluginSetup,
  onPluginSetupFinish,
  providerConnect,
  onProviderConnectSuccess,
  onProviderConnectCancel,
  busy,
  voiceReady,
  voicePhase,
  yolo,
  slashCommands,
  queueMessages,
  priorityMessage,
  editingMessage,
  onEditNext,
  onEditCancel,
  onInterrupt,
  field,
  commandHotkeys,
  onShiftTab,
  externalInsert,
  onPermissionDecide,
  onApprovalDecide,
  onPickerSelect,
  onPickerCancel,
  onSubmit,
  onPasteText,
}) => {
  if (pendingPermission) {
    return (
      <PermissionDialog
        call={pendingPermission.call}
        ctx={pendingPermission.ctx}
        workspace={session.cwd}
        queueDepth={pendingPermissionDepth}
        onDecide={(decision) => onPermissionDecide(pendingPermission, decision)}
      />
    );
  }
  if (pendingApproval) {
    return (
      <ApprovalDialog
        request={pendingApproval.request}
        onDecide={(decision) => onApprovalDecide(decision)}
      />
    );
  }
  if (question) {
    const item = question.question.questions[0];
    if (item?.vaultName) {
      const { questionId } = question.question;
      return (
        <EnvShareDialog
          key={questionId}
          item={item}
          submit={async (value) => {
            if (!session.questions?.shareEnv) throw new Error('Env Share unavailable.');
            await session.questions.shareEnv(questionId, value);
          }}
        />
      );
    }
    return (
      <QuestionDialog
        question={question.question}
        flow={question.flow}
        sending={question.sending}
        error={question.error}
        onKey={question.press}
      />
    );
  }
  if (pluginSetup) {
    return (
      <PluginSetupDialog
        key={pluginSetup.packageName}
        packageName={pluginSetup.packageName}
        spec={pluginSetup.spec}
        onFinish={onPluginSetupFinish}
      />
    );
  }
  if (providerConnect && session.providerSetup) {
    return (
      <ProviderConnectDialog
        key={providerConnect.providerId}
        providerId={providerConnect.providerId}
        setup={session.providerSetup}
        onSuccess={onProviderConnectSuccess}
        onCancel={onProviderConnectCancel}
      />
    );
  }
  if (picker) {
    return picker.kind === 'model' || picker.kind === 'plugins' ? (
      <ListPicker
        title={picker.title}
        tabs={picker.tabs}
        {...(picker.initialTabId ? { initialTabId: picker.initialTabId } : {})}
        searchable={picker.searchable ?? true}
        {...(picker.searchPlaceholder ? { searchPlaceholder: picker.searchPlaceholder } : {})}
        onSelect={(id) => onPickerSelect(picker, id)}
        onCancel={onPickerCancel}
      />
    ) : (
      <ListPicker
        title={picker.title}
        options={picker.options}
        {...(picker.kind === 'sessions' && picker.searchable ? { searchable: true } : {})}
        {...(picker.kind === 'sessions' && picker.searchPlaceholder
          ? { searchPlaceholder: picker.searchPlaceholder }
          : {})}
        onSelect={(id) => onPickerSelect(picker, id)}
        onCancel={onPickerCancel}
      />
    );
  }
  // The queue strip touches the input directly (no border-bottom on
  // the queue, no margin-top on the input). The wrapper carries a
  // single line of margin so the strip — or, when empty, the input —
  // has breathing room from the chat above.
  return (
    <Box flexDirection="column" marginTop={1}>
      <QueueView messages={queueMessages} priority={priorityMessage} editing={editingMessage} />
      <InputBox
        field={field}
        onSubmit={onSubmit}
        onUp={onEditNext}
        onEscape={editingMessage ? onEditCancel : undefined}
        onInterrupt={onInterrupt}
        disabled={false}
        yolo={yolo}
        voicePhase={voicePhase}
        slashCommands={editingMessage ? NO_COMMANDS : slashCommands}
        placeholder={editingMessage ? EDIT_PLACEHOLDER : buildPromptPlaceholder(busy, voiceReady)}
        onPasteText={onPasteText}
        commandHotkeys={commandHotkeys}
        onShiftTab={onShiftTab}
        externalInsert={externalInsert}
      />
    </Box>
  );
};

/** A message that waits is sent as text, also when it starts with a slash. */
const NO_COMMANDS: ReadonlyArray<SlashCommand> = [];
const EDIT_PLACEHOLDER = 'write the message anew, or press Esc to keep it as it was';

export function buildPromptPlaceholder(busy: boolean, voiceReady = true): string {
  if (busy) return 'add a follow-up — it will run after the current response';
  return voiceReady
    ? 'ask about this workspace…  / commands  ·  Ctrl+R voice'
    : 'ask about this workspace…  / commands';
}
