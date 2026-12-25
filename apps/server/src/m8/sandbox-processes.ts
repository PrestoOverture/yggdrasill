import { dlopen, FFIType, ptr } from "bun:ffi";

const globalName = 2; // SANDBOX_FILTER_GLOBAL_NAME
const quiet = 0x40000000; // SANDBOX_CHECK_NO_REPORT

/** The Mach service name that only the sandbox with this ID may look up. No such service exists. */
export const sandboxMark = (id: string) => `yggdrasill.inspect.${id}`;

function openLibrary() {
  // sandbox_check takes its filter value as a variadic argument. On Apple silicon that is the first
  // argument on the stack, after eight register arguments. On Intel it is the fourth argument.
  const { i32, ptr: pointer } = FFIType;
  return dlopen("/usr/lib/libSystem.B.dylib", {
    sandbox_check: { args: [i32, pointer, i32, pointer, pointer, pointer, pointer, pointer, pointer], returns: i32 },
    proc_listallpids: { args: [pointer, i32], returns: i32 },
  }).symbols;
}

let library: ReturnType<typeof openLibrary> | undefined;
const operation = Buffer.from("mach-lookup\0");

function mayLookUp(pid: number, name: Buffer) {
  const value = ptr(name);
  return library!.sandbox_check(pid, ptr(operation), globalName | quiet, value, value, value, value, value, value) === 0;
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
  const own = Buffer.from(`${sandboxMark(id)}\0`);
  // An unconfined process may look up any name, so a second name that this sandbox denies tells them apart.
  const other = Buffer.from(`${sandboxMark(id)}.other\0`);
  return (pid: number) => mayLookUp(pid, own) && !mayLookUp(pid, other);
}

/** Every process in the sandbox with this ID. */
export function sandboxedProcesses(id: string): number[] {
  return processIds().filter(member(id));
}

function send(pid: number, signal: NodeJS.Signals) {
  try { process.kill(pid, signal); } catch { /* It has already exited. */ }
}

/** Kills the whole sandbox. Returns false if it still has processes at the deadline. */
export async function killSandbox(id: string, timeoutMs = 20_000): Promise<boolean> {
  const inside = member(id);
  const deadline = performance.now() + timeoutMs;
  // Skipping processes already known to be outside makes a pass quick enough to overtake a command that keeps forking.
  const outside = new Set<number>();
  // Stop everything before killing anything. A killed process makes room under the process limit for a new one.
  const frozen = new Set<number>();
  const killFrozen = () => {
    // Another process of the sandbox can have ended one of these, so its ID may belong to someone else by now.
    for (const pid of frozen) if (inside(pid)) send(pid, "SIGKILL");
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
      send(pid, "SIGSTOP");
      frozen.add(pid);
      fresh = true;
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
