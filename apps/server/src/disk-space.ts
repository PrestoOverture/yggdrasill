import { statfs } from "node:fs/promises";

export async function hasMinimumFreeSpace(path: string, minimum = Number(process.env.YGG_ACCEPTANCE_MIN_FREE_GB ?? 10)) {
  const { bavail, bsize } = await statfs(path);
  return Number.isFinite(minimum) && minimum >= 0 && bavail * bsize >= minimum * 1024 ** 3;
}
