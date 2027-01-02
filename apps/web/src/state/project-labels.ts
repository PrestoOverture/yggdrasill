import type { Project } from "@ygg/protocol";

export type ProjectLabelInput = Pick<Project, "id" | "name" | "path">;

type ParsedParentPath = {
  id: string;
  absolute: boolean;
  parents: string[];
  depth: number;
};

function splitParentSegments(rawPath: string): { absolute: boolean; parents: string[] } {
  const normalized = rawPath.replace(/\\/g, "/").trim();
  const absolute = normalized.startsWith("/");
  const trimmed = normalized.replace(/\/+$/u, "");
  const parts = trimmed.split("/").filter(part => part.length > 0);
  if (parts.length <= 1) {
    return { absolute, parents: [] };
  }
  return { absolute, parents: parts.slice(0, -1) };
}

function parentLabelAtDepth(entry: ParsedParentPath): string | null {
  if (entry.parents.length === 0) {
    return entry.absolute ? "/" : null;
  }
  const depth = Math.min(Math.max(1, entry.depth), entry.parents.length);
  return `${entry.parents.slice(entry.parents.length - depth).join("/")}/`;
}

/**
 * Computes a short muted parent-folder suffix (e.g. `p/`, `work/app/`) only for
 * projects that share a name with at least one other open project.
 * Each colliding project gets the shortest path ending that distinguishes it from
 * every other project with the same name.
 */
export function resolveProjectParentLabels(
  projects: readonly ProjectLabelInput[],
): Map<string, string> {
  const result = new Map<string, string>();
  const byName = new Map<string, ProjectLabelInput[]>();

  for (const project of projects) {
    const key = project.name.trim();
    const list = byName.get(key);
    if (list) list.push(project);
    else byName.set(key, [project]);
  }

  for (const group of byName.values()) {
    if (group.length < 2) continue;
    const entries: ParsedParentPath[] = group.map(project => {
      const { absolute, parents } = splitParentSegments(project.path);
      return {
        id: project.id,
        absolute,
        parents,
        depth: parents.length > 0 ? 1 : 0,
      };
    });

    for (;;) {
      const counts = new Map<string, number>();
      for (const entry of entries) {
        const label = parentLabelAtDepth(entry) ?? "";
        counts.set(label, (counts.get(label) ?? 0) + 1);
      }
      let grew = false;
      for (const entry of entries) {
        const label = parentLabelAtDepth(entry) ?? "";
        if ((counts.get(label) ?? 0) > 1 && entry.depth < entry.parents.length) {
          entry.depth += 1;
          grew = true;
        }
      }
      if (!grew) break;
    }

    for (const entry of entries) {
      const label = parentLabelAtDepth(entry);
      if (label) {
        result.set(entry.id, label);
      }
    }
  }

  return result;
}

/**
 * Formats a project's accessible / tooltip name with its disambiguating parent
 * folder when present (e.g. `p/money`), or just its name when unique.
 */
export function formatProjectDisplayName(name: string, parentLabel: string | null | undefined): string {
  if (!parentLabel) return name;
  return `${parentLabel}${name}`;
}
