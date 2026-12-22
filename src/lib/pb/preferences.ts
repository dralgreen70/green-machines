import { prisma } from "@/lib/prisma";
import { isMissingTable } from "@/lib/auth/viewer";

/** Does this account get PB emails? On unless they turned it off; null until the table exists. */
export async function pbEmailsOn(userId: number): Promise<boolean | null> {
  try {
    return (await prisma.emailPreference.findUnique({ where: { userId } }))?.pbRecaps ?? true;
  } catch (error) {
    if (isMissingTable(error)) return null;
    throw error;
  }
}

export async function setPbEmails(userId: number, on: boolean): Promise<void> {
  const data = { pbRecaps: on, updatedAt: new Date() };
  await prisma.emailPreference.upsert({ where: { userId }, create: { userId, ...data }, update: data });
}
