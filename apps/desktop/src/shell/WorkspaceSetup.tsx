import { Button } from '@moxxy/desktop-ui';
import { Shell } from '../onboarding/chrome';
import { folderName } from '@/lib/folder-name';
import { NameWorkspaceModal } from './workspace-sidebar/NameWorkspaceModal';
import { useNewWorkspace } from './useNewWorkspace';

interface Props {
  busy: boolean;
  onPick?: () => void;
  onDefault?: () => void;
  error?: string | null;
}

export function WorkspaceSetupView({ busy, onPick, onDefault, error }: Props) {
  return (
    <Shell steps={[{id:'workspace', label:'Workspace'}]} currentIndex={0}>
      <div className="onboard-start">
        <header className="onboard-start__head">
          <h2 className="onboard-start__title">Create a workspace</h2>
          <p className="onboard-start__sub">Choose a folder for your new chats or start in the Moxxy folder.</p>
        </header>
        <Button size="lg" disabled={busy} onClick={onPick}>Choose a folder</Button>
        <Button variant="ghost" size="lg" disabled={busy} onClick={onDefault}>Use the Moxxy folder</Button>
        {error && <p className="onboard-error" role="alert">{error}</p>}
      </div>
    </Shell>
  );
}

export function WorkspaceSetup() {
  const setup = useNewWorkspace();
  return <>
    <WorkspaceSetupView busy={setup.busy} error={setup.error} onPick={setup.onStartNewWorkspace} onDefault={setup.createDefault} />
    {setup.pendingFolder && <NameWorkspaceModal
      defaultName={folderName(setup.pendingFolder) ?? 'New workspace'}
      folder={setup.pendingFolder}
      onCancel={() => setup.setPendingFolder(null)}
      onSubmit={setup.onCreateWorkspace}
    />}
  </>;
}
