/**
 * Skills tab — redesigned. Three zones:
 *
 *   ┌──────────┬────────────────────────────────────────────────┐
 *   │ list     │ editor                                         │
 *   │          │  ┌── header (name + Preview/Edit + actions) ──┐│
 *   │ + New    │  │                                            ││
 *   │ ✨ Gen   │  │  body  (markdown preview OR textarea)      ││
 *   │          │  │                                            ││
 *   └──────────┴────────────────────────────────────────────────┘
 *
 * Generate-with-AI flow opens a modal that runs a turn against the
 * active workspace's session with a skill-shaped prompt template,
 * streams the assistant's output into a preview, and persists on
 * confirm. The generated content is dropped into the editor so the
 * user can tweak before committing.
 *
 * This is the thin container: it owns the editor state (active skill,
 * loaded body, dirty/save flags, modal intents) and wires the gallery,
 * editor, and the create / generate / delete modals together.
 */

import { useEffect, useState } from 'react';
import { Button, Icon, ConfirmModal } from '@moxxy/desktop-ui';
import { SkillGallery } from './skills/SkillGallery';
import { SkillEditor } from './skills/SkillEditor';
import { CreateSkillModal } from './skills/CreateSkillModal';
import { GenerateSkillModal } from './skills/GenerateSkillModal';
import { SkillHomeFoldersSwitch } from './skills/SkillHomeFoldersSwitch';
import { useSkillHomeFolders } from './skills/useSkillHomeFolders';
import { useSkillWorkspace } from './skills/useSkillWorkspace';
import type { useSettings } from '@moxxy/client-core';
import type { SkillSource } from '@moxxy/desktop-ipc-contract';

/** The open skill; one with a `source` sits in another agent's folder and is read-only here. */
interface OpenSkill {
  readonly name: string;
  readonly source?: SkillSource;
  readonly scope?: 'workspace';
  /** The workspace a workspace skill was opened from. */
  readonly workspaceId?: string;
}

/** Only `~/.moxxy/skills` is edited here; a workspace or another agent's folder is shown read-only. */
const readOnly = (skill: OpenSkill): boolean => skill.source !== undefined || skill.scope !== undefined;

/** Where to read the open skill from, as `settings.readSkill` takes it; undefined for `~/.moxxy/skills`. */
const whereOf = (
  skill: OpenSkill,
): { source?: SkillSource; scope?: 'workspace'; workspaceId?: string } | undefined =>
  readOnly(skill)
    ? {
        ...(skill.source ? { source: skill.source } : {}),
        ...(skill.scope ? { scope: skill.scope } : {}),
        ...(skill.workspaceId ? { workspaceId: skill.workspaceId } : {}),
      }
    : undefined;

export function SkillsView({
  s,
}: {
  readonly s: ReturnType<typeof useSettings>;
}): JSX.Element {
  const [active, setActive] = useState<OpenSkill | null>(null);
  const [body, setBody] = useState('');
  const [serverBody, setServerBody] = useState('');
  const [mode, setMode] = useState<'edit' | 'preview'>('preview');
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [deletePending, setDeletePending] = useState<string | null>(null);
  const [createOpen, setCreateOpen] = useState<{ initial?: string } | null>(null);
  const [generateOpen, setGenerateOpen] = useState(false);

  const homeFolders = useSkillHomeFolders(s.refresh);
  const workspace = useSkillWorkspace(s.skills);
  const readSkill = s.readSkill;
  useEffect(() => {
    if (!active) {
      setBody('');
      setServerBody('');
      return;
    }
    let cancelled = false;
    setLoading(true);
    const where = whereOf(active);
    void (where ? readSkill(active.name, where) : readSkill(active.name)).then((b) => {
      if (cancelled) return;
      setBody(b);
      setServerBody(b);
      setLoading(false);
    });
    return () => {
      cancelled = true;
    };
    // Depend on the stable `readSkill` callback, not the whole `s` object —
    // `useSettings()` returns a fresh object literal every render, so `[active, s]`
    // re-runs this effect (and clobbers in-progress edits) on any unrelated refresh.
  }, [active, readSkill]);

  const dirty = body !== serverBody;

  const onSave = async (): Promise<void> => {
    if (!active || !dirty) return;
    setSaving(true);
    await s.writeSkill(active.name, body);
    setServerBody(body);
    setSaving(false);
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      {!active && (
        <SkillGallery
          skills={workspace.skills}
          workspace={{ options: workspace.options, selectedId: workspace.selectedId, onSelect: workspace.select }}
          onPick={(skill) =>
            setActive({
              name: skill.name,
              ...(skill.source ? { source: skill.source } : {}),
              ...(skill.scope ? { scope: skill.scope } : {}),
              ...(skill.scope && workspace.selectedId ? { workspaceId: workspace.selectedId } : {}),
            })
          }
          onCreate={() => setCreateOpen({})}
          onGenerate={() => setGenerateOpen(true)}
          controls={
            <SkillHomeFoldersSwitch
              enabled={homeFolders.enabled}
              busy={homeFolders.busy}
              disabled={homeFolders.loading}
              error={homeFolders.error}
              onChange={(enabled) => void homeFolders.setEnabled(enabled)}
            />
          }
        />
      )}
      {active && (
        <Button
          variant="chip"
          onClick={() => setActive(null)}
          style={{ alignSelf: 'flex-start', borderRadius: 'var(--radius-block)' }}
        >
          <Icon name="chevron-right" size={14} style={{ transform: 'rotate(180deg)' }} />
          All skills
        </Button>
      )}
      {active && (
        <SkillEditor
          name={active.name}
          readOnly={readOnly(active)}
          body={body}
          onBodyChange={setBody}
          mode={mode}
          onModeChange={setMode}
          dirty={dirty}
          loading={loading}
          saving={saving}
          onSave={() => void onSave()}
          onDelete={() => setDeletePending(active.name)}
        />
      )}

      {createOpen !== null && (
        <CreateSkillModal
          initial={createOpen.initial}
          existing={s.skills.map((sk) => sk.name)}
          onCancel={() => setCreateOpen(null)}
          onSubmit={async (name, content) => {
            await s.writeSkill(name, content);
            setActive({ name });
            setCreateOpen(null);
          }}
        />
      )}
      {generateOpen && (
        <GenerateSkillModal
          onCancel={() => setGenerateOpen(false)}
          onUseGenerated={(content) => {
            setGenerateOpen(false);
            setCreateOpen({ initial: content });
          }}
        />
      )}
      {deletePending && (
        <ConfirmModal
          title="Delete skill?"
          message={`Remove ${deletePending}? The file under ~/.moxxy/skills will be deleted.`}
          confirmLabel="Delete"
          destructive
          onCancel={() => setDeletePending(null)}
          onConfirm={async () => {
            await s.deleteSkill(deletePending);
            if (active && !readOnly(active) && active.name === deletePending) setActive(null);
            setDeletePending(null);
          }}
        />
      )}
    </div>
  );
}
