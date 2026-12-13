import { NameSessionModal } from './NameSessionModal';
import { useNewSessionPrompt } from './useNewSessionPrompt';

/** Shows the new-session naming dialog whenever one is asked for. Mounted once at the app root. */
export function NewSessionPromptHost(): JSX.Element | null {
  const prompt = useNewSessionPrompt();
  if (!prompt.deskId) return null;
  return <NameSessionModal onCancel={prompt.cancel} onSubmit={(name) => void prompt.confirm(name)} />;
}
