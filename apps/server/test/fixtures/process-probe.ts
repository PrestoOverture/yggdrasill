// Asks for everything macOS tells about another process of the same account.
import { dlopen, ptr } from "bun:ffi";
import { spawnSync } from "node:child_process";

export function probeProcess(pid: number, value: string) {
  const { sysctl, proc_pidinfo } = dlopen("/usr/lib/libSystem.B.dylib", {
    sysctl: { args: ["ptr", "u32", "ptr", "ptr", "ptr", "usize"], returns: "i32" },
    proc_pidinfo: { args: ["i32", "i32", "u64", "ptr", "i32"], returns: "i32" },
  }).symbols;
  const environment = [49, 38].map(name => { // KERN_PROCARGS2 and KERN_PROCARGS
    const buffer = Buffer.alloc(1 << 20);
    const status = sysctl(ptr(new Int32Array([1, name, pid])), 3, ptr(buffer), ptr(new BigUint64Array([1n << 20n])), null, 0);
    return status === 0 && buffer.includes(value);
  });
  return { environment, info: proc_pidinfo(pid, 3, 0, ptr(Buffer.alloc(4096)), 4096) > 0 };
}

export function probeTools(pid: number) {
  // Debugging tools need the process's task port. This one is refused at once, or takes long to list all memory.
  const memory = spawnSync("/usr/bin/vmmap", [String(pid)], { encoding: "utf8", timeout: 3000, killSignal: "SIGKILL" });
  return {
    memory: !/cannot examine process/.test(memory.stderr),
    launchd: spawnSync("/bin/launchctl", ["print", `pid/${pid}`]).status === 0,
  };
}

if (import.meta.main) {
  const [pid, value] = Bun.argv.slice(2);
  if (pid !== "child") console.log(JSON.stringify({ ...probeProcess(Number(pid), value), ...probeTools(Number(pid)) }));
  else {
    // The probe's own child, which it must still be able to manage.
    const child = Bun.spawn([process.execPath, "-e", "setTimeout(() => {}, 10_000)"], { env: { FIXTURE_TOKEN: value }, stdout: "ignore" });
    await Bun.sleep(300);
    const answers = probeProcess(child.pid, value);
    child.kill();
    await child.exited;
    console.log(JSON.stringify({ ...answers, stopped: child.signalCode }));
  }
}
