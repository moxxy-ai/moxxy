/**
 * Browse view — a readable, full-width gallery of skill cards (icon + name +
 * description) with the create / generate actions in the header. A box with a
 * workspace picker shows the chosen workspace's own skills; the global ones
 * follow. Picking a card opens the editor; the gallery is hidden while editing.
 */

import { Button, Icon, Select } from '@moxxy/desktop-ui';
import type { SkillFile } from '@moxxy/desktop-ipc-contract';
import { TabHeader } from '../TabHeader';
import { EmptyState, SearchBox } from '../settings-primitives';
import { skillDisplayName } from './skill-name';
import { skillKey, skillSourceLabel } from './skill-groups';
import type { SkillWorkspaceOption } from './useSkillWorkspace';
import { useSkillGallery } from './useSkillGallery';

export function SkillGallery({
  skills,
  onPick,
  onCreate,
  onGenerate,
  controls,
  workspace,
}: {
  readonly skills: ReadonlyArray<SkillFile>;
  readonly onPick: (skill: SkillFile) => void;
  readonly onCreate: () => void;
  readonly onGenerate: () => void;
  /** Settings shown under the header, e.g. which folders are read. */
  readonly controls?: React.ReactNode;
  /** The workspaces to pick from and the one shown; no workspace box without it. */
  readonly workspace?: {
    readonly options: ReadonlyArray<SkillWorkspaceOption>;
    readonly selectedId: string | null;
    readonly onSelect: (id: string) => void;
  };
}): JSX.Element {
  const gallery = useSkillGallery(skills);
  const { query, setQuery } = gallery;
  const showWorkspace = workspace !== undefined && workspace.options.length > 0;
  const chosen = workspace?.options.find((option) => option.id === workspace.selectedId);
  // Without a workspace box every skill is listed together.
  const globalSkills = showWorkspace ? gallery.global : [...gallery.workspace, ...gallery.global];
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      <TabHeader
        title="Skills"
        count={skills.length}
        description="Reusable instructions the agent loads when your message matches a skill's triggers. Create one, or generate it with AI."
        actions={
          <>
            <Button
              variant="chip"
              onClick={onGenerate}
              style={{ fontSize: 'var(--type-ui)', padding: '8px 13px', gap: 7 }}
            >
              <Icon name="spark" size={14} />
              Generate with AI
            </Button>
            <Button variant="cta" onClick={onCreate} style={{ gap: 7 }}>
              <Icon name="plus" size={14} />
              New skill
            </Button>
          </>
        }
      />

      {controls}

      {(skills.length > 0 || showWorkspace) && (
        <SearchBox value={query} onChange={setQuery} placeholder="Search skills…" />
      )}

      {showWorkspace && workspace && (
        <section
          aria-label="Workspace skills"
          style={{
            display: 'flex',
            flexDirection: 'column',
            gap: 12,
            padding: 16,
            background: 'var(--color-card-bg)',
            border: '1px solid var(--color-card-border)',
            borderRadius: 'var(--radius-card)',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
            <div style={{ minWidth: 0 }}>
              <h3 style={headingStyle}>Workspace skills</h3>
              {chosen && (
                <div
                  className="mono"
                  title={chosen.cwd}
                  style={{
                    fontSize: 'var(--type-label)',
                    color: 'var(--color-text-dim)',
                    whiteSpace: 'nowrap',
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                  }}
                >
                  {chosen.cwd}
                </div>
              )}
            </div>
            <Select
              aria-label="Workspace"
              tone="soft"
              value={workspace.selectedId ?? ''}
              onChange={(e) => workspace.onSelect(e.target.value)}
              style={{ maxWidth: 260, flexShrink: 0 }}
            >
              {workspace.options.map((option) => (
                <option key={option.id} value={option.id}>
                  {option.name}
                </option>
              ))}
            </Select>
          </div>
          {gallery.workspace.length > 0 ? (
            <SkillGrid skills={gallery.workspace} onPick={onPick} />
          ) : (
            <p style={noteStyle}>
              {query.trim()
                ? `No skills in this workspace match “${query}”.`
                : 'No skills in this workspace. Moxxy reads .moxxy/skills, .claude/skills and .agents/skills in its folder.'}
            </p>
          )}
        </section>
      )}

      {skills.length === 0 && !showWorkspace ? (
        <EmptyState icon="spark" text="No skills yet." />
      ) : globalSkills.length === 0 ? (
        !showWorkspace && (
          <p style={{ ...noteStyle, padding: '24px 4px' }}>No skills match “{query}”.</p>
        )
      ) : (
        <section aria-label="Global skills" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          {showWorkspace && <h3 style={headingStyle}>Global</h3>}
          <SkillGrid skills={globalSkills} onPick={onPick} />
        </section>
      )}
    </div>
  );
}

const headingStyle: React.CSSProperties = {
  margin: 0,
  fontSize: 'var(--type-ui)',
  fontWeight: 600,
  color: 'var(--color-text-muted)',
};

const noteStyle: React.CSSProperties = {
  margin: 0,
  fontSize: 'var(--type-ui)',
  color: 'var(--color-text-dim)',
};

function SkillGrid({
  skills,
  onPick,
}: {
  readonly skills: ReadonlyArray<SkillFile>;
  readonly onPick: (skill: SkillFile) => void;
}): JSX.Element {
  return (
    <div
      style={{
        display: 'grid',
        gridTemplateColumns: 'repeat(auto-fill, minmax(280px, 1fr))',
        gap: 12,
      }}
    >
      {skills.map((skill) => (
        <SkillCard key={skillKey(skill)} skill={skill} onPick={onPick} />
      ))}
    </div>
  );
}

function SkillCard({
  skill,
  onPick,
}: {
  readonly skill: SkillFile;
  readonly onPick: (skill: SkillFile) => void;
}): JSX.Element {
  const folder = skillSourceLabel(skill);
  return (
    <button
      key={`${skill.source ?? 'moxxy'}:${skill.name}`}
      type="button"
      className="skill-card"
      onClick={() => onPick(skill)}
      style={{
        textAlign: 'left',
        display: 'flex',
        flexDirection: 'column',
        gap: 10,
        padding: 16,
        minWidth: 0,
        maxWidth: '100%',
        overflow: 'hidden',
        minHeight: 104,
        background: 'var(--color-card-bg)',
        border: '1px solid var(--color-card-border)',
        borderRadius: 'var(--radius-card)',
      }}
    >
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: 10,
          minWidth: 0,
          width: '100%',
          overflow: 'hidden',
        }}
      >
        <span
          aria-hidden
          style={{
            width: 32,
            height: 32,
            flexShrink: 0,
            borderRadius: 'var(--radius-block)',
            background: 'var(--color-primary-soft)',
            color: 'var(--color-primary-strong)',
            display: 'inline-flex',
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <Icon name="spark" size={16} />
        </span>
        <span
          className="mono"
          style={{
            flex: 1,
            minWidth: 0,
            fontSize: 'var(--type-ui)',
            fontWeight: 600,
            color: 'var(--color-text)',
            whiteSpace: 'nowrap',
            overflow: 'hidden',
            textOverflow: 'ellipsis',
          }}
        >
          {skillDisplayName(skill.name)}
        </span>
        <Icon
          name="chevron-right"
          size={15}
          style={{ color: 'var(--color-text-dim)', flexShrink: 0 }}
        />
      </div>
      <p
        style={{
          margin: 0,
          fontSize: 'var(--type-row)',
          lineHeight: 1.5,
          color: skill.problem
            ? 'var(--color-red-text)'
            : skill.description
              ? 'var(--color-text-muted)'
              : 'var(--color-text-dim)',
          display: '-webkit-box',
          WebkitLineClamp: 3,
          WebkitBoxOrient: 'vertical',
          overflow: 'hidden',
        }}
      >
        {skill.problem
          ? `Agent can't load this skill — ${skill.problem}`
          : (skill.description ?? 'No description.')}
      </p>
      {folder && (
        <span className="mono" style={{ fontSize: 'var(--type-label)', color: 'var(--color-text-dim)' }}>
          {folder}
        </span>
      )}
    </button>
  );
}
