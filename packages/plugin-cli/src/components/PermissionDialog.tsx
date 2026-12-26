import path from 'node:path';
import React, { useState } from 'react';
import { Box, Text, useInput } from 'ink';
import type {
  PendingToolCall,
  PermissionContext,
  PermissionDecision,
} from '@moxxy/sdk';
import { Colors } from '../theme.js';
import { Modal } from './Modal.js';
import { redactSecrets } from './redact.js';
import { terminalSafeText } from './terminal-text.js';

/** Stringify tool input only for the optional details view. */
export function previewToolInput(input: unknown): string {
  try {
    return JSON.stringify(redactSecrets(input)).slice(0, 200);
  } catch {
    return '[unserializable]';
  }
}

export interface PermissionPresentation {
  readonly title: string;
  readonly action: string;
  readonly targetLabel: string;
  readonly target: string;
  readonly impact: string;
  readonly sessionLabel: string;
  readonly sessionScope: { readonly inputKeys: ReadonlyArray<string> };
}

/** The tools that only look, with the inputs that say where: an agent's own search names the folder `path`, Moxxy's `cwd`. */
const LOOKS: ReadonlyMap<string, { readonly keys: ReadonlyArray<string>; readonly title: string; readonly action: string }> = new Map([
  ['Read', { keys: ['file_path'], title: 'Read this file?', action: 'read this file' }],
  ['Glob', { keys: ['path', 'cwd'], title: 'List files here?', action: 'list files here' }],
  ['Grep', { keys: ['path', 'cwd'], title: 'Search files here?', action: 'search files here' }],
]);

/** Translate an internal tool request into the decision the user is making. */
export function describePermissionRequest(
  call: PendingToolCall,
  ctx: PermissionContext,
  workspace: string,
): PermissionPresentation {
  const input = isRecord(call.input) ? call.input : {};
  const workspaceName = path.basename(workspace) || workspace;

  if (call.name === 'Bash') {
    return {
      title: 'Run this command?',
      action: 'Moxxy wants to run a shell command.',
      targetLabel: 'Command',
      target: terminalSafeText(stringInput(input, 'command', '(command not provided)'), 240),
      impact: 'It can read or change files and start processes on this computer.',
      sessionLabel: 'allow this exact command for this run',
      sessionScope: { inputKeys: presentKeys(input, ['command', 'cwd']) },
    };
  }

  if (call.name === 'Write' || call.name === 'Edit') {
    const file = stringInput(input, 'file_path', '(file not provided)');
    return {
      title: 'Change this file?',
      action: call.name === 'Write' ? 'Moxxy wants to write a file.' : 'Moxxy wants to edit a file.',
      targetLabel: 'File',
      target: displayPath(file, workspace),
      impact: 'This changes content on disk. You can review the result in git.',
      sessionLabel: 'allow changes to this file for this run',
      sessionScope: { inputKeys: ['file_path'] },
    };
  }

  const look = LOOKS.get(call.name);
  if (look) {
    const key = look.keys.find((candidate) => typeof input[candidate] === 'string');
    const location = key === undefined ? workspace : stringInput(input, key, workspace);
    // Moxxy's own look-only tools ask only about what lies outside, also where a
    // link in the workspace leads; an agent may ask about any place.
    const asksAnywhere = ctx.toolPermission !== undefined && ctx.toolPermission.workspace === undefined;
    const outside = !asksAnywhere || relativeInside(location, workspace) === null;
    return {
      title: outside ? 'Access outside this workspace?' : look.title,
      action: `Moxxy wants to ${look.action}.`,
      targetLabel: 'Location',
      target: displayPath(location, workspace),
      impact: outside
        ? `This can reveal files that are not part of ${workspaceName}.`
        : 'This only reads. Nothing on disk changes.',
      sessionLabel: 'allow this location for this run',
      sessionScope: { inputKeys: look.keys },
    };
  }

  const inputKeys = Object.keys(input).sort();
  return {
    title: 'Allow this action?',
    action: terminalSafeText(ctx.toolDescription?.trim() || `Moxxy wants to use ${call.name}.`, 160),
    targetLabel: 'Action',
    target: terminalSafeText(call.name, 80),
    impact: 'This optional capability needs your approval before it can continue.',
    sessionLabel: 'allow the same action for this run',
    sessionScope: { inputKeys },
  };
}

export interface PermissionDialogProps {
  readonly call: PendingToolCall;
  readonly ctx: PermissionContext;
  readonly workspace: string;
  readonly queueDepth?: number;
  readonly onDecide: (decision: PermissionDecision) => void;
}

export const PermissionDialog: React.FC<PermissionDialogProps> = ({
  call,
  ctx,
  workspace,
  queueDepth = 0,
  onDecide,
}) => {
  const [details, setDetails] = useState(false);
  const presentation = describePermissionRequest(call, ctx, workspace);

  useInput((input, key) => {
    const ch = input.toLowerCase();
    if (ch === 'y' || key.return) onDecide({ mode: 'allow' });
    else if (ch === 'a') {
      onDecide({ mode: 'allow_session', sessionScope: presentation.sessionScope });
    } else if (ch === 'd') setDetails((visible) => !visible);
    else if (ch === 'n' || key.escape) onDecide({ mode: 'deny', reason: 'user declined' });
  });

  const queueNote = queueDepth > 0 ? `${queueDepth} more decision${queueDepth === 1 ? '' : 's'} queued` : undefined;
  return (
    <Modal
      title="02 ACT · approval"
      subtitle={queueNote}
      hints={`Enter allow once · A ${presentation.sessionLabel} · D details · Esc deny`}
    >
      <Text bold>{presentation.title}</Text>
      <Text dimColor>{presentation.action}</Text>
      <Box
        flexDirection="column"
        marginTop={1}
        paddingX={1}
        borderStyle="single"
        borderColor={Colors.busy}
      >
        <Text dimColor>{presentation.targetLabel}</Text>
        <Text>{presentation.target}</Text>
        <Box marginTop={1}>
          <Text color={Colors.busy}>Consequence  </Text>
          <Text>{presentation.impact}</Text>
        </Box>
      </Box>
      {details ? (
        <Box flexDirection="column" marginTop={1}>
          <Text dimColor>Technical details</Text>
          <Text dimColor>Capability: {call.name}</Text>
          <Text dimColor>Input: {previewToolInput(call.input)}</Text>
          {ctx.skillContext ? <Text dimColor>Requested by: {ctx.skillContext}</Text> : null}
        </Box>
      ) : null}
      <Box marginTop={1}>
        <Text>[Enter]</Text>
        <Text dimColor> once  </Text>
        <Text>[A]</Text>
        <Text dimColor> this run  </Text>
        <Text color={Colors.danger}>[Esc]</Text>
        <Text dimColor> deny</Text>
      </Box>
    </Modal>
  );
};

function stringInput(input: Record<string, unknown>, key: string, fallback: string): string {
  return typeof input[key] === 'string' ? input[key] : fallback;
}

function presentKeys(input: Record<string, unknown>, keys: ReadonlyArray<string>): string[] {
  return keys.filter((key) => input[key] !== undefined);
}

function displayPath(candidate: string, workspace: string): string {
  if (!path.isAbsolute(candidate)) return terminalSafeText(candidate, 240);
  return terminalSafeText(relativeInside(candidate, workspace) ?? candidate, 240);
}

/** The path as seen from the workspace (`.` for its root), or null when it lies outside. */
function relativeInside(candidate: string, workspace: string): string | null {
  const relative = path.relative(workspace, path.resolve(workspace, candidate));
  // An absolute answer is another drive on Windows.
  if (relative === '..' || relative.startsWith(`..${path.sep}`) || path.isAbsolute(relative)) return null;
  return relative || '.';
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
