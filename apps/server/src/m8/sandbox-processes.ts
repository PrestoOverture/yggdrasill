import { dlopen, FFIType, ptr } from "bun:ffi";
import { randomUUID } from "node:crypto";
import { constants } from "node:os";
import { mkdir, readdir, realpath, unlink, writeFile } from "node:fs/promises";
import { join } from "node:path";

const globalName = 2; // SANDBOX_FILTER_GLOBAL_NAME
const quiet = 0x40000000; // SANDBOX_CHECK_NO_REPORT

// Two fictitious Mach names with the same shape. The exact allow/deny pair is
// inherited across fork, exec, setsid and reparenting, even with an empty env.
const allowed = (id: string) => `yggdrasill.sandbox.${id}`;
const denied = (id: string) => allowed(id.slice(0, -1) + (id.endsWith("0") ? "1" : "0"));

function openLibrary() {
  // sandbox_check takes its filter value as a variadic argument. On Apple silicon that is the first
  // argument on the stack, after eight register arguments. On Intel it is the fourth argument.
  const { i32, ptr: pointer } = FFIType;
  return dlopen("/usr/lib/libSystem.B.dylib", {
    sandbox_check: { args: [i32, pointer, i32, pointer, pointer, pointer, pointer, pointer, pointer], returns: i32 },
    proc_listallpids: { args: [pointer, i32], returns: i32 },
    mach_task_self: { args: [], returns: i32 },
    task_name_for_pid: { args: [i32, i32, pointer], returns: i32 },
    task_info: { args: [i32, i32, pointer, pointer], returns: i32 },
    mach_port_deallocate: { args: [i32, i32], returns: i32 },
    proc_signal_with_audittoken: { args: [pointer, i32], returns: i32 },
  }).symbols;
}

let library: ReturnType<typeof openLibrary> | undefined;
const operation = Buffer.from("mach-lookup\0");

function lookup(pid: number, name: Buffer) {
  const value = ptr(name);
  return library!.sandbox_check(pid, ptr(operation), globalName | quiet, value, value, value, value, value, value);
}

export function processIds(): number[] {
  library ??= openLibrary();
  const buffer = new Int32Array(32_768);
  const count = library.proc_listallpids(ptr(buffer), buffer.byteLength);
  if (count <= 0) throw new Error("Could not list processes");
  return [...buffer.subarray(0, count)].filter(pid => pid > 0);
}

/**
 * A process cannot leave its sandbox, so this also recognises one that started its own session, lost its
 * parent or replaced its environment. Those are invisible to a process tree.
 */
function member(id: string) {
  const own = Buffer.from(`${allowed(id)}\0`);
  const other = Buffer.from(`${denied(id)}\0`);
  // Check the allow last. A vanished PID can look like a denial.
  return (pid: number) => lookup(pid, other) === 1 && lookup(pid, own) === 0;
}

/** Every process in the sandbox with this ID. */
export function sandboxedProcesses(id: string): number[] {
  return processIds().filter(member(id));
}

// TASK_AUDIT_TOKEN includes both the PID and the kernel's PID version. Signal
// that exact instance, never a replacement between the policy check and kill.
function auditToken(pid: number) {
  const lib = library ??= openLibrary();
  const self = lib.mach_task_self();
  const port = new Uint32Array(1);
  if (lib.task_name_for_pid(self, pid, ptr(port)) !== 0) return;
  try {
    const token = new Uint32Array(8);
    const count = new Uint32Array([token.length]);
    if (lib.task_info(port[0], 15, ptr(token), ptr(count)) === 0 && count[0] === token.length && token[5] === pid) return token;
  } finally {
    lib.mach_port_deallocate(self, port[0]);
  }
}

/** Kills the whole sandbox. Returns false if it still has processes at the deadline. */
export async function killSandbox(id: string, timeoutMs = 20_000): Promise<boolean> {
  const inside = member(id);
  const deadline = performance.now() + timeoutMs;
  // Skipping processes already known to be outside makes a pass quick enough to overtake a command that keeps forking.
  const outside = new Set<number>();
  // Stop everything before killing anything. A killed process makes room under the process limit for a new one.
  const frozen = new Map<number, Uint32Array>();
  const killFrozen = () => {
    for (const [pid, token] of frozen) {
      if (library!.proc_signal_with_audittoken(ptr(token), constants.signals.SIGKILL) === 0) {
        console.warn(`Stopped process ${pid} in sandbox ${id}`);
      }
    }
    frozen.clear();
  };
  // A process can fork between the listing and its signal, so only consecutive empty listings count as done.
  for (let empty = 0, pass = 1; empty < 3; pass++) {
    let fresh = false;
    for (const pid of processIds()) {
      if (outside.has(pid) || frozen.has(pid)) continue;
      if (!inside(pid)) {
        outside.add(pid);
        continue;
      }
      const token = auditToken(pid);
      if (token && inside(pid) && library!.proc_signal_with_audittoken(ptr(token), constants.signals.SIGSTOP) === 0) {
        frozen.set(pid, token);
        fresh = true;
      } else {
        // Retry an exec race. Never fall back to signalling a bare PID.
        empty = 0;
      }
    }
    const late = performance.now() >= deadline;
    if (fresh) empty = 0;
    if (late || !fresh) {
      if (!frozen.size) {
        empty++;
        // A process ID can be used again, so an empty listing counts only if it checked everything.
        outside.clear();
      }
      killFrozen();
    }
    if (late) return !sandboxedProcesses(id).length;
    if (!fresh) await Bun.sleep(2);
    else if (pass % 20 === 0) await Bun.sleep(0);
  }
  return true;
}

// Only this server writes the registry. It holds no target PIDs or commands.
// Record the owner before spawn, and forget the mark only after an empty scan.
async function registry(dataDir: string, create: boolean) {
  const path = join(await realpath(dataDir), "sandboxes");
  if (create) await mkdir(path, { recursive: true, mode: 0o700 });
  if (await realpath(path) !== path) throw new Error("Invalid sandbox registry");
  return path;
}

export async function registerSandbox(dataDir: string) {
  const id = randomUUID();
  const owner = auditToken(process.pid);
  if (!owner) throw new Error("Could not identify the sandbox owner");
  const path = join(await registry(dataDir, true), `${process.pid}-${owner[7]}-${id}`);
  await writeFile(path, "", { mode: 0o600, flag: "wx" });
  return {
    id,
    rules: `(deny mach-lookup (global-name "${denied(id)}"))\n(allow mach-lookup (global-name "${allowed(id)}"))`,
    async stop() {
      if (!await killSandbox(id)) throw new Error("Could not stop sandbox processes");
    },
    async release() {
      await unlink(path);
    },
  };
}

export async function recoverSandboxes(dataDir: string) {
  if (process.platform !== "darwin") return;
  const directory = await registry(dataDir, false).catch(error => {
    if (error.code !== "ENOENT") throw error;
  });
  if (!directory) return;
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const match = /^(\d+)-(\d+)-([a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12})$/.exec(entry.name);
    if (!entry.isFile() || !match) continue;
    const [, pidText, version, id] = match;
    const pid = Number(pidText);
    if (pid <= 1 || pid > 0x7fffffff) continue;
    try {
      process.kill(pid, 0);
      const current = auditToken(pid);
      if (!current || current[7] === Number(version)) continue;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ESRCH") continue;
    }
    if (await killSandbox(id)) {
      await unlink(join(directory, entry.name)).catch(error => {
        if (error.code !== "ENOENT") throw error;
      });
    } else console.warn(`Could not stop processes in orphaned sandbox ${id}`);
  }
}
