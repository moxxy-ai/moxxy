/**
 * Browse view — a readable, full-width gallery of skill cards (icon + name +
 * description) with the create / generate actions in the header. Picking a
 * card opens the editor; the gallery is hidden while editing.
 */

import { Button, Icon } from '@moxxy/desktop-ui';
import type { SkillFile } from '@moxxy/desktop-ipc-contract';
import { TabHeader } from '../TabHeader';
import { EmptyState, SearchBox } from '../settings-primitives';
import { skillDisplayName } from './skill-name';
import { skillKey, skillSourceLabel } from './skill-groups';
import { useSkillGallery } from './useSkillGallery';

export function SkillGallery({
  skills,
  onPick,
  onCreate,
  onGenerate,
}: {
  readonly skills: ReadonlyArray<SkillFile>;
  readonly onPick: (skill: SkillFile) => void;
  readonly onCreate: () => void;
  readonly onGenerate: () => void;
}): JSX.Element {
  const { query, setQuery, groups } = useSkillGallery(skills);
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

      {skills.length > 0 && (
        <SearchBox value={query} onChange={setQuery} placeholder="Search skills…" />
      )}

      {skills.length === 0 ? (
        <EmptyState icon="spark" text="No skills yet." />
      ) : groups.length === 0 ? (
        <p style={{ margin: 0, padding: '24px 4px', fontSize: 'var(--type-ui)', color: 'var(--color-text-dim)' }}>
          No skills match “{query}”.
        </p>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
          {groups.map((group) => (
            <section key={group.key} aria-label={group.title} style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              {group.title && (
                <h3
                  style={{
                    margin: 0,
                    fontSize: 'var(--type-ui)',
                    fontWeight: 600,
                    color: 'var(--color-text-muted)',
                  }}
                >
                  {group.title}
                </h3>
              )}
              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: 'repeat(auto-fill, minmax(280px, 1fr))',
                  gap: 12,
                }}
              >
                {group.skills.map((skill) => (
                  <SkillCard key={skillKey(skill)} skill={skill} onPick={onPick} />
                ))}
              </div>
            </section>
          ))}
        </div>
      )}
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
