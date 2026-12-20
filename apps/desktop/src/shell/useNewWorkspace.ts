import { useState } from 'react';
import { api, useDesks, toErrorMessage } from '@moxxy/client-core';

export function useNewWorkspace() {
  const desks = useDesks();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pendingFolder, setPendingFolder] = useState<string | null>(null);
  async function createDefault() {
    setBusy(true);
    try {
      await api().invoke('desks.createDefault');
      await desks.refresh();
    } catch (problem) {
      setError(toErrorMessage(problem));
    } finally {
      setBusy(false);
    }
  }
  const onStartNewWorkspace = async (): Promise<void> => {
    setBusy(true);
    try {
      const folder = await desks.pickFolder();
      if (folder) setPendingFolder(folder);
    } finally {
      setBusy(false);
    }
  };

  const onCreateWorkspace = async (name: string): Promise<void> => {
    if (!pendingFolder) return;
    const folder = pendingFolder;
    setPendingFolder(null);
    const desk = await desks.create(name.trim(), folder);
    if (desk) await desks.setActive(desk.id);
  };

  return { busy, pendingFolder, setPendingFolder, onStartNewWorkspace, onCreateWorkspace, createDefault, error: error ?? desks.error };
}
