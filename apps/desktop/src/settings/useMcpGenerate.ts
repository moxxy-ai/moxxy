import { useEffect, useRef, useState } from 'react';
import { api, toErrorMessage } from '@moxxy/client-core';
import type { IpcCommands, IpcEvents } from '@moxxy/desktop-ipc-contract';
import type { OpenQuestion } from '@moxxy/sdk/questions';

type Results = Awaited<ReturnType<IpcCommands['settings.mcpGenerate']>>;
type Step = IpcEvents['settings.mcpSetupProgress']['step'];

export function useMcpGenerate(workspaceId: string | undefined, refresh: () => Promise<void>) {
  const [description, setDescription] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [results, setResults] = useState<Results>([]);
  const [step, setStep] = useState<Step>('preparing');
  const [taskId, setTaskId] = useState<string | null>(null);
  const [question, setQuestion] = useState<OpenQuestion | null>(null);
  const current = useRef<string | null>(null);
  const canGenerate = Boolean(workspaceId && description.trim() && !taskId);

  useEffect(() => {
    const stopProgress = api().subscribe('settings.mcpSetupProgress', (progress) => {
      if (current.current === progress.taskId) setStep(progress.step);
    });
    const stopQuestions = api().subscribe('settings.mcpSetupQuestion', (update) => {
      if (current.current === update.taskId) setQuestion(update.question);
    });
    return () => {
      stopProgress();
      stopQuestions();
      const id = current.current;
      current.current = null;
      if (id) void api().invoke('settings.mcpCancelGenerate', { taskId: id }).catch(() => undefined);
    };
  }, [workspaceId]);

  async function generate(): Promise<void> {
    if (!workspaceId || !description.trim() || current.current) return;
    const id = crypto.randomUUID();
    current.current = id;
    setTaskId(id);
    setError(null);
    setResults([]);
    setQuestion(null);
    setStep('preparing');
    try {
      const added = await api().invoke('settings.mcpGenerate', {
        workspaceId,
        taskId: id,
        description: description.trim(),
      });
      if (current.current !== id) return;
      await refresh().catch(() => undefined);
      if (current.current === id) setResults(added);
    } catch (cause) {
      if (current.current === id) setError(toErrorMessage(cause));
    } finally {
      if (current.current === id) {
        current.current = null;
        setTaskId(null);
        setQuestion(null);
      }
    }
  }

  return { description, setDescription, error, results, step, taskId, question, canGenerate, generate };
}
