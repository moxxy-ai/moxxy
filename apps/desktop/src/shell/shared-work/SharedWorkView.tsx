import { Modal } from '@moxxy/desktop-ui';
import type { SharedWork } from '@moxxy/desktop-ipc-contract';
import type { SharedWorkDisplay } from '@moxxy/sdk/tool-display';
import { SharedWorkBlock } from '../../chat/shared-work/SharedWorkBlock';
import type { SharedWorkViewModel } from './useSharedWorkView';

/** Every shared work of a workspace, each as its card, under the chat that leads it. */
export function SharedWorkView({ model }: { readonly model: SharedWorkViewModel }): JSX.Element {
  return (
    <Modal title="Shared work" onClose={model.close} width={640} className="work-view">
      {model.empty ? (
        <p className="work-view__empty">
          No shared work in this workspace yet. Point a message at other chats with # and ask the chat to share the
          work between them.
        </p>
      ) : (
        model.groups.map((group) => (
          <section key={group.id} className="work-view__group" data-group={group.id} data-testid="shared-work-group">
            <h3 className="work-view__heading">
              {group.title} <span className="work-view__count">{group.works.length}</span>
            </h3>
            {group.works.map((work) => (
              <div key={work.id} className="work-view__item">
                <button
                  type="button"
                  className="work-view__lead"
                  aria-label={`Open #${work.lead.chatName}`}
                  onClick={() => model.openLead(work)}
                >
                  Led by #{work.lead.chatName}
                </button>
                <SharedWorkBlock display={displayOf(work)} />
              </div>
            ))}
          </section>
        ))
      )}
    </Modal>
  );
}

function displayOf(work: SharedWork): SharedWorkDisplay {
  return {
    kind: 'shared-work',
    workId: work.id,
    title: work.title,
    steps: work.steps.map((s) => ({ title: s.title, chatId: s.assignee.chatId, chatName: s.assignee.chatName })),
  };
}
