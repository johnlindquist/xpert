import path from "node:path";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";

export function findPackageRoot(fromImportMetaUrl: string): string {
  let dir = path.dirname(fileURLToPath(fromImportMetaUrl));
  while (true) {
    if (existsSync(path.join(dir, "package.json"))) return dir;
    const parent = path.dirname(dir);
    if (parent === dir) return dir; // give up
    dir = parent;
  }
}

export function resolveFromPackage(fromImportMetaUrl: string, rel: string): string {
  const root = findPackageRoot(fromImportMetaUrl);
  return path.resolve(root, rel);
}
