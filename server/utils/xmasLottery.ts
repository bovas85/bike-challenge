import type { H3Event } from "h3";

/**
 * Shared helpers for the Xmas Lottery winner area. KV layout: `entry:<email>`,
 * `winner:<label>`, `access:<label>` (password hash and public prize name),
 * `claim:<label>` (story posted) and `prize:<label>` (voucher, once released).
 * Labels look like `2026-W49`, with `2026-W49-2` for extra winners that week.
 */
export interface LotteryDrawKv {
  get: (key: string) => Promise<string | null>;
  put: (key: string, value: string) => Promise<void>;
  list: (options: { prefix: string; cursor?: string }) => Promise<{
    keys: { name: string }[];
    list_complete: boolean;
    cursor?: string;
  }>;
}

export interface LotteryWinner {
  label: string;
  email: string;
  pickedAt: string;
}

export function getLotteryKv(event: H3Event): LotteryDrawKv | undefined {
  return (
    event.context as { cloudflare?: { env?: { XMAS_LOTTERY?: LotteryDrawKv } } }
  )?.cloudflare?.env?.XMAS_LOTTERY;
}

/** Shows at most the first three letters, and never the whole name or domain. */
export function maskEmail(email: string): string {
  const local = email.split("@")[0] ?? "";
  const visible = local.length > 3 ? 3 : 1;
  return `${local.slice(0, visible)}•••••`;
}

async function listKeys(kv: LotteryDrawKv, prefix: string): Promise<string[]> {
  const names: string[] = [];
  let cursor: string | undefined;
  do {
    const page = await kv.list({ prefix, cursor });
    names.push(...page.keys.map((key) => key.name));
    cursor = page.list_complete ? undefined : page.cursor;
  } while (cursor);
  return names;
}

export async function readJson<T>(
  kv: LotteryDrawKv,
  key: string,
): Promise<T | null> {
  const raw = await kv.get(key);
  if (raw === null) return null;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

export async function readWinners(kv: LotteryDrawKv): Promise<LotteryWinner[]> {
  const keys = await listKeys(kv, "winner:");
  const records = await Promise.all(
    keys.map(async (key) => {
      const record = await readJson<{ email?: string; pickedAt?: string }>(
        kv,
        key,
      );
      if (!record?.email) return null;
      return {
        label: key.slice("winner:".length),
        email: record.email.trim().toLowerCase(),
        pickedAt: record.pickedAt ?? "",
      };
    }),
  );
  return records
    .filter((record): record is LotteryWinner => record !== null)
    .sort((a, b) => a.pickedAt.localeCompare(b.pickedAt));
}

export async function hashPassword(
  email: string,
  password: string,
): Promise<string> {
  const normalized = password.toUpperCase().replace(/[^A-Z0-9]/g, "");
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(`${email}:${normalized}`),
  );
  return Array.from(new Uint8Array(digest), (byte) =>
    byte.toString(16).padStart(2, "0"),
  ).join("");
}

export interface LotteryAccess {
  email?: string;
  hash?: string;
  prizeName?: string;
}

/** Returns the winner only when both the email and its emailed password match. */
export async function authenticateWinner(
  kv: LotteryDrawKv,
  email: string,
  password: string,
) {
  const winners = await readWinners(kv);
  for (const winner of winners.filter((w) => w.email === email)) {
    const access = await readJson<LotteryAccess>(kv, `access:${winner.label}`);
    if (
      access?.email === email &&
      access.hash === (await hashPassword(email, password))
    ) {
      return { winner, winners, access };
    }
  }
  return null;
}

/**
 * Rebuilds the pool one winner was drawn from. Only masked names are returned,
 * so other entrants' email addresses never leave the server.
 */
export async function buildDrawPool(
  kv: LotteryDrawKv,
  winner: LotteryWinner,
  winners: LotteryWinner[],
) {
  const earlierWinners = new Set(
    winners.filter((w) => w.pickedAt < winner.pickedAt).map((w) => w.email),
  );
  const entryKeys = await listKeys(kv, "entry:");
  const entries = await Promise.all(
    entryKeys.map(async (key) => ({
      email: key.slice("entry:".length),
      submittedAt:
        (await readJson<{ submittedAt?: string }>(kv, key))?.submittedAt ?? "",
    })),
  );

  const pool = entries
    .filter(
      (entry) =>
        entry.email === winner.email ||
        (!earlierWinners.has(entry.email) &&
          entry.submittedAt <= winner.pickedAt),
    )
    .sort((a, b) => a.submittedAt.localeCompare(b.submittedAt))
    .map((entry) => entry.email);
  if (!pool.includes(winner.email)) pool.push(winner.email);

  return {
    entries: pool.map(maskEmail),
    winnerIndex: pool.indexOf(winner.email),
    winnerName: maskEmail(winner.email),
  };
}
