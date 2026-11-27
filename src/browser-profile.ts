import { lstat, realpath, rm } from "node:fs/promises";
import { join, sep } from "node:path";
import type { Config } from "./config.js";

const profileDirectory = ".browser-profile";
const namedDirectory = "named";

function profileSegments(browser: Config["browser"], profile?: string): string[] {
  return profile === undefined ? [browser] : [namedDirectory, browser + "-" + profile];
}

export function browserProfilePath(directory: string, browser: Config["browser"], profile?: string): string {
  return join(directory, profileDirectory, ...profileSegments(browser, profile));
}

async function requireDirectory(path: string): Promise<boolean> {
  try {
    const entry = await lstat(path);
    if (!entry.isDirectory() || entry.isSymbolicLink()) {
      throw new Error("Expected a regular directory at " + path);
    }
    return true;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return false;
    throw error;
  }
}

async function clearProfileDirectory(directory: string, segments: string[]): Promise<void> {
  const parts = [profileDirectory, ...segments];
  const profile = join(directory, ...parts);
  let path = directory;
  for (const part of parts) {
    path = join(path, part);
    if (!await requireDirectory(path)) {
      console.log("No browser profile at " + profile);
      return;
    }
  }

  const base = await realpath(directory);
  const expected = join(base, ...parts);
  const target = await realpath(profile);
  if (target !== expected || !target.startsWith(join(base, profileDirectory) + sep)) {
    throw new Error("Browser profile resolves outside its expected path: " + profile);
  }
  await rm(target, { recursive: true, force: true });
  console.log("Cleared browser profile at " + profile);
}

export async function clearBrowserProfile(directory: string, browser: Config["browser"], profile?: string): Promise<void> {
  await clearProfileDirectory(directory, profileSegments(browser, profile));
}

export async function clearBrowserProfiles(directory: string): Promise<void> {
  for (const segment of ["msedge", "chrome", namedDirectory]) {
    await clearProfileDirectory(directory, [segment]);
  }
}
