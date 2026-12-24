// Runs inside a confined process and reports what that process can reach.
import { lstat, readFile } from "node:fs/promises";
import { createConnection } from "node:net";

export type AccessTargets = {
  reads?: Record<string, string>;
  stats?: Record<string, string>;
  // A Unix socket path or a loopback TCP port.
  connects?: Record<string, string | number>;
};
export type AccessResults = Record<keyof AccessTargets, Record<string, string>>;

// Seatbelt can report a denied Unix connect as ECONNREFUSED. Tests check from outside the sandbox that a listener is up.
const denials = ["EPERM", "EACCES", "ECONNREFUSED"];

async function outcome(action: () => Promise<unknown>) {
  try {
    await action();
    return "ok";
  } catch (error) {
    const { code = "unknown" } = error as NodeJS.ErrnoException;
    return denials.includes(code) ? "denied" : code;
  }
}

function connect(target: string | number) {
  return new Promise<void>((resolve, reject) => {
    const socket = typeof target === "number"
      ? createConnection({ host: "127.0.0.1", port: target }) : createConnection({ path: target });
    socket.once("connect", () => { socket.destroy(); resolve(); });
    socket.once("error", reject);
  });
}

async function outcomes<T>(targets: Record<string, T> = {}, action: (target: T) => Promise<unknown>) {
  return Object.fromEntries(await Promise.all(Object.entries(targets).map(async ([name, target]) =>
    [name, await outcome(() => action(target))])));
}

export async function probeAccess({ reads, stats, connects }: AccessTargets): Promise<AccessResults> {
  return {
    reads: await outcomes(reads, path => readFile(path)),
    stats: await outcomes(stats, path => lstat(path)),
    connects: await outcomes(connects, connect),
  };
}

if (import.meta.main) {
  const [targets, reportTo] = Bun.argv.slice(2);
  const results = JSON.stringify(await probeAccess(JSON.parse(targets)));
  if (reportTo) await fetch(reportTo, { method: "POST", body: results });
  else console.log(results);
}
