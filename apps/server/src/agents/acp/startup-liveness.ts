import { execFile } from "node:child_process";
import { promisify } from "node:util";

const exec = promisify(execFile);

function cpuSeconds(time: string): number {
  const [clock, days] = time.split("-").reverse();
  return clock.split(":").reduce((seconds, part) => seconds * 60 + Number(part), 0) + Number(days ?? 0) * 86400;
}

export async function processTreeCpu(rootPid: number): Promise<Map<number, number>> {
  // Bun's subprocess resourceUsage is available only after exit. Include descendants
  // because adapters can wait silently while a launcher or the app server does work.
  const { stdout } = await exec("/bin/ps", ["-axo", "pid=,ppid=,time="]);
  const children = new Map<number, number[]>();
  const times = new Map<number, number>();
  for (const line of stdout.trim().split("\n")) {
    const [pidText, ppidText, time] = line.trim().split(/\s+/);
    if (!time) continue;
    const pid = Number(pidText);
    const ppid = Number(ppidText);
    times.set(pid, cpuSeconds(time));
    const siblings = children.get(ppid);
    if (siblings) siblings.push(pid);
    else children.set(ppid, [pid]);
  }
  const tracked = new Map<number, number>();
  const pending = [rootPid];
  while (pending.length) {
    const pid = pending.pop()!;
    const time = times.get(pid);
    if (time === undefined || tracked.has(pid)) continue;
    tracked.set(pid, time);
    pending.push(...(children.get(pid) ?? []));
  }
  return tracked;
}

/**
 * Members of a process group and all their descendants, including those that
 * moved to another group or session. Empty when ps is unavailable.
 */
export async function processGroupTree(groupId: number, roots: Iterable<number> = []): Promise<number[]> {
  try {
    const { stdout } = await exec("/bin/ps", ["-axo", "pid=,ppid=,pgid="], { timeout: 2000 });
    const children = new Map<number, number[]>();
    const pending = [...roots];
    for (const line of stdout.trim().split("\n")) {
      const [pid, ppid, pgid] = line.trim().split(/\s+/).map(Number);
      if (!pid || Number.isNaN(ppid)) continue;
      if (pgid === groupId) pending.push(pid);
      const siblings = children.get(ppid);
      if (siblings) siblings.push(pid);
      else children.set(ppid, [pid]);
    }
    const found = new Set<number>();
    while (pending.length) {
      const pid = pending.pop()!;
      if (found.has(pid)) continue;
      found.add(pid);
      pending.push(...children.get(pid) ?? []);
    }
    return [...found];
  } catch {
    return [];
  }
}
