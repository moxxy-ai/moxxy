# @moxxy/plugin-provider-antigravity

## 0.54.1

### Patch Changes

- Updated dependencies [a82e594]
  - @moxxy/sdk@0.54.1
  - @moxxy/agent-connection-kit@0.4.1
  - @moxxy/plugin-provider-acp@0.54.1

## 0.54.0

### Minor Changes

- f5af1a3: An agent says in one short sentence what it is about to do before it uses its first tool, in the language of the request, so its own words soon replace "I'm working on your request.". API providers get the rule with Moxxy's conduct note, Claude Code, Codex and OpenCode through the instructions of Moxxy's MCP server. A question that needs no tool is still answered directly.

  Google Antigravity now follows Moxxy's two rules for agents, the feminine form and this first sentence. It never put the server's instructions in its prompt, so Moxxy sends them beside the first message of a session.

### Patch Changes

- Updated dependencies [f5af1a3]
- Updated dependencies [8210cb3]
  - @moxxy/sdk@0.54.0
  - @moxxy/agent-connection-kit@0.4.0
  - @moxxy/plugin-provider-acp@0.54.0

## 0.53.1

### Patch Changes

- @moxxy/sdk@0.53.1
- @moxxy/plugin-provider-acp@0.53.1
- @moxxy/agent-connection-kit@0.3.1

## 0.53.0

### Minor Changes

- fc849b4: Connect Google Antigravity with a Google account, see the active model and use Moxxy tools and parallel subagents in a resumable chat. Clear account models on sign-out, show when a subagent was stopped and offer Update only for supported installations. Keep the indicator at 100% when Google refuses a request before the usage report catches up.

### Patch Changes

- Updated dependencies [fc849b4]
- Updated dependencies [8040fdd]
  - @moxxy/agent-connection-kit@0.3.0
  - @moxxy/plugin-provider-acp@0.53.0
  - @moxxy/sdk@0.53.0
