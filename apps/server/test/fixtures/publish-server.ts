import { join } from "node:path";
import { startServer } from "../../src/index.js";
import { openStore } from "../../src/store/index.js";
import { FakePackageEngine } from "./fake-package-engine.js";

// The server in a process of its own, so that a test can kill it part-way through a Git command.
const dataDir = process.argv[2];
const { server, token } = startServer({
  store: openStore(join(dataDir, "ygg.db")), dataDir, port: 0, directoryPicker: null,
  containerEngine: new FakePackageEngine(), m8Timings: { tickMs: 0 },
});
process.stdout.write(JSON.stringify({ origin: server.url.origin, token }) + "\n");
