# Yggdrasill

Yggdrasill runs local coding-agent sessions and displays a feature board for each Git repository.

## Quick start

Install Bun 1.4 and Git. To use Claude Code or Codex, have `npx` on your `PATH` and set up the agent’s authentication. For Claude Code, put the `claude` executable on `PATH` so the ACP adapter can use it.

```sh
bun install
bun run start
```

Open the full `http://127.0.0.1:4317/?token=…` URL printed by the server. Choose **+ Project** and enter the absolute path to a local Git repository. Choose **+ New session**, select an agent profile, and send a prompt. To view a repository’s feature board, add `.yggdrasill/board.json` to the repository and switch to **Board**.

For development, run `bun run dev` and open the printed Vite URL with its token. `YGG_PORT` sets the API port, and `YGG_DATA_DIR` sets the local data directory (default `~/.yggdrasill`). Vite uses port 5173.
