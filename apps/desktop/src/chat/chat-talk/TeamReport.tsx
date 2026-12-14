import { Icon } from '@moxxy/desktop-ui';
import { MoxxyMark } from '../../components/MoxxyMark';
import { TraceEntry } from '../trace/TraceEntry';
import { MarkdownBody } from '../MarkdownBody';
import { ActionRow } from '../blocks/ActionRow';
import { useChatTalk } from './ChatTalkContext';
import type { Report } from './team-report';

export function TeamReport({ report, text, time }: {
  readonly report: Report;
  readonly text: string;
  readonly time: string | undefined;
}): JSX.Element {
  const { name } = useChatTalk();
  return (
    <TraceEntry kind="agent" actions={<ActionRow text={text} />}>
      <div className="team-report">
        <div className="team-report__author"><MoxxyMark size={26} /><strong>{name}</strong><time>{time}</time></div>
        <div className="bubble bubble--agent team-report__body">
          <div className="team-report__label"><Icon name="check" size={16} aria-hidden />Team response</div>
          <MarkdownBody text={report.introduction} streaming={false} />
          {report.excerpt && (
            <div className="team-report__excerpt">
              <span><Icon name="clock" size={14} aria-hidden />{report.excerpt.time}</span>
              <strong>{report.excerpt.text}</strong>
            </div>
          )}
          {report.sections.map(({ title, body }, index) => (
            <details key={index}>
              <summary>{title}<Icon name="chevron-down" size={16} aria-hidden /></summary>
              <MarkdownBody text={body} streaming={false} />
            </details>
          ))}
        </div>
      </div>
    </TraceEntry>
  );
}
