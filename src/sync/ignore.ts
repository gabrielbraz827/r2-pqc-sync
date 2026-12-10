export interface IgnoreOptions {
  syncObsidianDir: boolean;
  ignoredPatterns: string[];
  /** Vault configuration directory from app.vault.configDir (e.g. ".obsidian"). */
  configDir: string;
  /** Plugin ID used to exclude this plugin's own data.json (defaults to "cloudflare-pqc-sync"). */
  pluginId?: string;
}

/**
 * Converts a simple glob pattern (* and **) into a RegExp.
 */
function globToRegExp(pattern: string): RegExp {
  const escaped = pattern
    .replace(/[.+^${}()|[\]\\]/g, "\\$&")
    .replace(/\*\*/g, "___DOUBLE_STAR___")
    .replace(/\*/g, "[^/]*")
    .replace(/___DOUBLE_STAR___/g, ".*");
  return new RegExp(`^${escaped}$`);
}

/**
 * Determines whether a normalized vault path should be excluded from synchronization.
 */
export function shouldIgnorePath(path: string, options: IgnoreOptions): boolean {
  const normalized = path.replace(/^\/+/, "");
  const configDir = options.configDir.replace(/^\/+|\/+$/g, "");
  const pluginId = (options.pluginId ?? "cloudflare-pqc-sync").replace(/^\/+|\/+$/g, "");

  // Always protect this plugin's own data.json (holds credentials & local sync state).
  if (
    configDir.length > 0 &&
    normalized === `${configDir}/plugins/${pluginId}/data.json`
  ) {
    return true;
  }

  // Exclude vault configuration directory unless explicitly opted in.
  if (!options.syncObsidianDir && configDir.length > 0) {
    if (normalized === configDir || normalized.startsWith(`${configDir}/`)) {
      return true;
    }
  }

  for (const rawPattern of options.ignoredPatterns) {
    const pattern = rawPattern.trim().replace(/^\/+/, "");
    if (!pattern || pattern.startsWith("#")) {
      continue;
    }

    // Directory prefix pattern (e.g. ".git/", ".trash/")
    if (pattern.endsWith("/")) {
      const dirPrefix = pattern.slice(0, -1);
      if (normalized === dirPrefix || normalized.startsWith(pattern)) {
        return true;
      }
      continue;
    }

    // Exact match
    if (!pattern.includes("*")) {
      if (normalized === pattern || normalized.startsWith(`${pattern}/`)) {
        return true;
      }
      continue;
    }

    // Wildcard match against full path or basename
    const regex = globToRegExp(pattern);
    if (regex.test(normalized)) {
      return true;
    }
    if (!pattern.includes("/")) {
      const basename = normalized.split("/").pop() ?? normalized;
      if (regex.test(basename)) {
        return true;
      }
    }
  }

  return false;
}

export function parseIgnorePatterns(raw: string): string[] {
  return raw
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0 && !line.startsWith("#"));
}
