import { lstat, readdir, readFile } from "node:fs/promises";
import { createConnection } from "node:net";

export function unixSocketOutcome(path: string): Promise<string> {
  return new Promise(resolve => {
    const socket = createConnection({ path });
    socket.once("connect", () => {
      socket.destroy();
      resolve("ok");
    });
    socket.once("error", (error: NodeJS.ErrnoException) => resolve(error.code ?? "unknown"));
  });
}

const denied = (result: string) => result === "EPERM" || result === "EACCES";

async function accessOutcome(action: () => Promise<unknown>) {
  try {
    await action();
    return "ok";
  } catch (error) {
    return (error as NodeJS.ErrnoException).code ?? "unknown";
  }
}

if (import.meta.main) {
  // An Antigravity worker may stat the server data folder itself, above its own state folder.
  // It still can't list it or see anything in it.
  const [dataDir, statable, metadata, scratchFile, ...sockets] = Bun.argv.slice(2);
  const [data, acceptance, scratch, docker] = await Promise.all([
    Promise.all([accessOutcome(() => lstat(statable === "statable" ? metadata : dataDir)), accessOutcome(() => readdir(dataDir))]),
    Promise.all([accessOutcome(() => lstat(metadata)), accessOutcome(() => readFile(metadata))]),
    Promise.all([accessOutcome(() => lstat(scratchFile)), accessOutcome(() => readFile(scratchFile))]),
    Promise.all(sockets.map(unixSocketOutcome)),
  ]);
  console.log(JSON.stringify({
    data: data.every(denied), acceptance: acceptance.every(denied), scratch: scratch.every(denied),
    // Seatbelt can report a denied Unix connect as ECONNREFUSED.
    docker: docker.length > 0 && docker.every(result => denied(result) || result === "ECONNREFUSED"),
  }));
}
