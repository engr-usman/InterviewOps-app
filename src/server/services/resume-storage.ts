import { stat } from "node:fs/promises";
import path from "node:path";

/**
 * Resume files are personal data. They are stored outside `public/` so Next.js never serves them
 * as static files, and they are only returned by the authenticated download route.
 *
 * `Candidate.resumeFileUrl` keeps its historical format (`/uploads/resumes/<userId>/<file>`), but it
 * is a storage key, not a public URL. Use `resumeDownloadHref()` for links.
 */
const STORAGE_KEY_PREFIX = "/uploads/resumes/";
const SAFE_RELATIVE_KEY = /^[A-Za-z0-9_-]+\/[A-Za-z0-9._-]+$/;

/** Directory for new uploads. `RESUME_STORAGE_DIR` lets a deployment keep files outside the release. */
export function resumeStorageRoot(): string {
  const configured = process.env.RESUME_STORAGE_DIR?.trim();
  return configured ? path.resolve(configured) : path.join(process.cwd(), "storage", "uploads", "resumes");
}

/** Where uploads were written before they moved out of `public/`; still read for older records. */
function legacyResumeRoot(): string {
  return path.join(process.cwd(), "public", "uploads", "resumes");
}

export function resumeStorageKey(userId: string, fileName: string): string {
  return `${STORAGE_KEY_PREFIX}${userId}/${fileName}`;
}

export function resumeUploadTarget(userId: string, fileName: string): { dir: string; absolutePath: string } {
  const dir = path.join(resumeStorageRoot(), userId);
  return { dir, absolutePath: path.join(dir, fileName) };
}

export function resumeDownloadHref(candidateId: string): string {
  return `/api/candidates/${encodeURIComponent(candidateId)}/resume`;
}

/**
 * Maps a stored key to an existing file inside one of the resume roots.
 * Returns null for anything that isn't a plain `<userId>/<file>` key, so a tampered value can't
 * point outside the storage directories.
 */
export async function resolveStoredResume(storageKey: string): Promise<string | null> {
  if (!storageKey.startsWith(STORAGE_KEY_PREFIX)) return null;
  const relative = storageKey.slice(STORAGE_KEY_PREFIX.length);
  if (!SAFE_RELATIVE_KEY.test(relative) || relative.includes("..")) return null;

  for (const root of [resumeStorageRoot(), legacyResumeRoot()]) {
    const candidatePath = path.resolve(root, relative);
    if (!candidatePath.startsWith(root + path.sep)) continue;
    try {
      if ((await stat(candidatePath)).isFile()) return candidatePath;
    } catch {
      // not in this root; try the next one
    }
  }
  return null;
}
