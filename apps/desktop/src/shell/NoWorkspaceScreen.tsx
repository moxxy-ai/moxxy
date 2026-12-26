import { useState } from 'react';
import { useDesks } from '@moxxy/client-core';
import { MoxxyMark } from '@/components/MoxxyMark';
import { NameWorkspaceModal } from './workspace-sidebar/NameWorkspaceModal';
import { folderName } from '@/lib/folder-name';

/**
 * Shown when the desk list is empty — the user removed the last workspace
 * (or skipped workspace creation during onboarding). Replaces the chat
 * surface so a deleted conversation is never visible and the composer is
 * never reachable. The "New workspace" button runs the same pick-folder →
 * name → create flow the sidebar uses; on success the new workspace becomes
 * active and the chat surface takes over.
 */
export function NoWorkspaceScreen(): JSX.Element {
  const desks = useDesks();
  const [busy, setBusy] = useState(false);
  const [pendingFolder, setPendingFolder] = useState<string | null>(null);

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

  return (
    <main className="field no-workspace">
      <div className="no-workspace__inner">
        <MoxxyMark size={48} />
        <h1>No workspace</h1>
        <p>
          Create a workspace to start a conversation. Files in the folder you
          pick stay on disk; only the workspace and its conversations are
          removed when you delete one.
        </p>
        <button
          type="button"
          className="btn-primary"
          disabled={busy}
          onClick={() => void onStartNewWorkspace()}
        >
          {busy ? 'Picking folder…' : 'New workspace'}
        </button>
      </div>
      {pendingFolder && (
        <NameWorkspaceModal
          defaultName={folderName(pendingFolder) ?? 'New workspace'}
          folder={pendingFolder}
          onCancel={() => setPendingFolder(null)}
          onSubmit={(name) => void onCreateWorkspace(name)}
        />
      )}
    </main>
  );
}