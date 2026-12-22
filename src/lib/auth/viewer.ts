import { prisma } from "@/lib/prisma";
import { isAdminEmail, USER_COOKIE } from "./account";
import { ADMIN_COOKIE, UPLOAD_COOKIE, userIdFromSession, verifySession } from "./session";

type Cookies = { get(name: string): { value: string } | undefined };

export interface Viewer {
  /** Signed-in parent, if any. */
  user: { id: number; email: string; isAdmin: boolean } | null;
  /**
   * Old-style access that covers every swimmer: the site admin password or
   * the shared family upload code. Kept while families move to accounts.
   */
  legacyAll: boolean;
}

export async function getViewer(cookies: Cookies): Promise<Viewer> {
  const legacyAll =
    verifySession(cookies.get(ADMIN_COOKIE)?.value, "admin") ||
    verifySession(cookies.get(UPLOAD_COOKIE)?.value, "upload");
  const id = userIdFromSession(cookies.get(USER_COOKIE)?.value);
  if (id == null) return { user: null, legacyAll };
  try {
    const user = await prisma.user.findUnique({ where: { id }, select: { id: true, email: true } });
    return { user: user ? { ...user, isAdmin: isAdminEmail(user.email) } : null, legacyAll };
  } catch (error) {
    if (isMissingTable(error)) return { user: null, legacyAll };
    throw error;
  }
}

/** The swimmers this visitor may see and manage: ids, or "all". */
export async function swimmerScope(viewer: Viewer): Promise<number[] | "all"> {
  if (viewer.legacyAll) return "all";
  if (!viewer.user) return [];
  const rows = await prisma.guardian.findMany({ where: { userId: viewer.user.id }, select: { swimmerId: true } });
  return rows.map((r) => r.swimmerId);
}

export function inScope(scope: number[] | "all", swimmerId: number): boolean {
  return scope === "all" || scope.includes(swimmerId);
}

/** The account tables haven't been created in this database yet. */
export function isMissingTable(error: unknown): boolean {
  return hasCode(error, "P2021");
}

/** Prisma's error code, read without instanceof so it holds for any copy of the client. */
export function hasCode(error: unknown, code: string): boolean {
  return typeof error === "object" && error !== null && (error as { code?: unknown }).code === code;
}
