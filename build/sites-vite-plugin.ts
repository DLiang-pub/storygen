import { access, cp, lstat, mkdir, readdir, rm } from "node:fs/promises";
import { basename, join, resolve } from "node:path";
import type { Plugin } from "vite";

async function exists(path: string): Promise<boolean> {
  try {
    await access(path);
    return true;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") {
      return false;
    }
    throw error;
  }
}

// Packages Sites metadata and migrations after Vite finishes compiling.
export function sites(): Plugin {
  let root = process.cwd();

  return {
    name: "sites",
    apply: "build",
    configResolved(config) {
      root = config.root;
    },
    async closeBundle() {
      const distributionRoot = resolve(root, "dist");
      await assertNoPrivateLocalAssets(distributionRoot);
      const outputDirectory = resolve(root, "dist", ".openai");
      const hostingConfig = resolve(root, ".openai", "hosting.json");
      const drizzleSource = resolve(root, "drizzle");

      await rm(outputDirectory, { recursive: true, force: true });
      await mkdir(outputDirectory, { recursive: true });

      if (await exists(hostingConfig)) {
        await cp(hostingConfig, resolve(outputDirectory, "hosting.json"));
      }
      if (await exists(drizzleSource)) {
        await cp(drizzleSource, resolve(outputDirectory, "drizzle"), {
          recursive: true,
        });
      }
      await assertNoPrivateLocalAssets(distributionRoot);
    },
  };
}

/**
 * Public/Sites output may contain code for private endpoints, but never the
 * ignored family manifest or reference bytes those endpoints can read in a
 * separately staged local runtime release.
 */
export async function assertNoPrivateLocalAssets(directory: string): Promise<void> {
  if (!(await exists(directory))) return;
  const rootInfo = await lstat(directory);
  if (rootInfo.isSymbolicLink() || !rootInfo.isDirectory()) {
    throw new Error(`Refusing to package a linked or invalid distribution root: ${directory}`);
  }
  const forbiddenNames = new Set([
    ".storygen-local",
    "custom-villains.local.json",
    "custom-villain-manifest.json",
  ]);
  const visit = async (current: string): Promise<void> => {
    for (const entry of await readdir(current, { withFileTypes: true })) {
      const candidate = join(current, entry.name);
      const candidateInfo = await lstat(candidate);
      if (entry.isSymbolicLink() || candidateInfo.isSymbolicLink()) {
        throw new Error(`Refusing to package a symbolic link in the public build: ${candidate}`);
      }
      if (forbiddenNames.has(entry.name) || forbiddenNames.has(basename(candidate))) {
        throw new Error(`Refusing to package private family villain data: ${candidate}`);
      }
      if (candidateInfo.isDirectory()) await visit(candidate);
    }
  };
  await visit(directory);
}
