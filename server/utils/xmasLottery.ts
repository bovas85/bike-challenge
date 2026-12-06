import { createError, getRequestURL, type H3Event } from "h3";

/**
 * Shared helpers for the Xmas Lottery winner area. KV layout: `entry:<email>`,
 * `winner:<label>`, `access:<email>` (label, password hash and prize name),
 * `claim:<label>` (story link / handle posted), `queued_prize:<label>` (optional
 * pre-staged voucher waiting for approval), `prize:<label>` (released voucher),
 * and `seen:<label>` (when the winner signed in).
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

export interface LotteryCloudflareEnv {
  XMAS_LOTTERY?: LotteryDrawKv;
  AGENTMAIL_API_KEY?: string;
  LOTTERY_APPROVAL_SECRET?: string;
  LOTTERY_NOTIFY_EMAIL?: string;
  LOTTERY_AGENTMAIL_INBOX?: string;
}

export interface LotteryWinner {
  label: string;
  email: string;
  pickedAt: string;
}

export interface LotteryClaim {
  email?: string;
  postedAt?: string;
  notifiedAt?: string;
  instagram?: string;
  storyUrl?: string;
}

export interface LotteryPrizeRecord {
  email?: string;
  text?: string;
  updatedAt?: string;
  approvedAt?: string;
}

export const DEFAULT_NOTIFY_EMAIL = "bovas85@gmail.com";
export const DEFAULT_AGENTMAIL_INBOX = "bovas85@agentmail.to";
const DEFAULT_PUBLIC_ORIGIN = "https://thebikechallenge.cc";
const MAX_STORY_URL_LENGTH = 500;

export function getLotteryEnv(event: H3Event): LotteryCloudflareEnv {
  const cfEnv =
    (event.context as { cloudflare?: { env?: LotteryCloudflareEnv } })
      ?.cloudflare?.env ?? {};
  return {
    XMAS_LOTTERY: cfEnv.XMAS_LOTTERY,
    AGENTMAIL_API_KEY:
      cfEnv.AGENTMAIL_API_KEY || process.env.AGENTMAIL_API_KEY || "",
    LOTTERY_APPROVAL_SECRET:
      cfEnv.LOTTERY_APPROVAL_SECRET ||
      process.env.LOTTERY_APPROVAL_SECRET ||
      "",
    LOTTERY_NOTIFY_EMAIL:
      cfEnv.LOTTERY_NOTIFY_EMAIL ||
      process.env.LOTTERY_NOTIFY_EMAIL ||
      DEFAULT_NOTIFY_EMAIL,
    LOTTERY_AGENTMAIL_INBOX:
      cfEnv.LOTTERY_AGENTMAIL_INBOX ||
      process.env.LOTTERY_AGENTMAIL_INBOX ||
      DEFAULT_AGENTMAIL_INBOX,
  };
}

export function getLotteryKv(event: H3Event): LotteryDrawKv | undefined {
  return getLotteryEnv(event).XMAS_LOTTERY;
}

const ALLOWED_PREVIEW_HOSTS = /^[a-z0-9-]+\.[a-z0-9-]+\.workers\.dev$/i;

export function getSafeRequestOrigin(event: H3Event): string {
  try {
    const url = getRequestURL(event);
    if (
      url.protocol === "https:" &&
      (url.hostname === "thebikechallenge.cc" ||
        url.hostname === "www.thebikechallenge.cc" ||
        ALLOWED_PREVIEW_HOSTS.test(url.hostname))
    ) {
      return url.origin;
    }
    if (
      url.protocol === "http:" &&
      (url.hostname === "127.0.0.1" || url.hostname === "localhost")
    ) {
      return url.origin;
    }
  } catch {
    // Minimal test events may omit Node req headers.
  }
  return DEFAULT_PUBLIC_ORIGIN;
}

/** Shows at most the first three letters, and never the whole name or domain. */
export function maskEmail(email: string): string {
  const local = email.split("@")[0] ?? "";
  const visible = local.length > 3 ? 3 : 1;
  return `${local.slice(0, visible)}•••••`;
}

export function sanitizeInstagramHandle(raw: string): string {
  return raw
    .trim()
    .replace(/^@+/, "")
    .replace(/[^A-Za-z0-9._]/g, "")
    .slice(0, 30);
}

/**
 * Parses a winner's story submission. Accepts an `https://` story link
 * (extracting `@username` from `/stories/<user>/...` when present) or a
 * plain `@username` fallback if Instagram does not provide a copyable link.
 */
export function parseStorySubmission(
  rawStoryUrl: string,
  rawInstagram: string,
) {
  const trimmedUrl = rawStoryUrl.trim().slice(0, MAX_STORY_URL_LENGTH);
  let storyUrl = "";
  let instagram = sanitizeInstagramHandle(rawInstagram);

  if (trimmedUrl) {
    if (/^https:\/\//i.test(trimmedUrl)) {
      let parsed: URL;
      try {
        parsed = new URL(trimmedUrl);
      } catch {
        return { storyUrl: "", instagram, invalidStoryUrl: true };
      }
      if (
        parsed.protocol !== "https:" ||
        !parsed.hostname.includes(".") ||
        /\s/.test(trimmedUrl)
      ) {
        return { storyUrl: "", instagram, invalidStoryUrl: true };
      }
      storyUrl = parsed.toString();
      if (!instagram && /^(www\.)?instagram\.com$/i.test(parsed.hostname)) {
        const match = /^\/stories\/([A-Za-z0-9._]+)(?:\/|$)/i.exec(
          parsed.pathname,
        );
        if (match?.[1]) {
          instagram = sanitizeInstagramHandle(match[1]);
        }
      }
    } else if (
      /^[a-z][a-z0-9+.-]*:/i.test(trimmedUrl) ||
      /\s/.test(trimmedUrl)
    ) {
      return { storyUrl: "", instagram, invalidStoryUrl: true };
    } else if (!instagram) {
      // Allow plain @handle fallback when a user enters their handle directly.
      instagram = sanitizeInstagramHandle(trimmedUrl);
      if (!instagram) {
        return { storyUrl: "", instagram: "", invalidStoryUrl: true };
      }
    }
  }

  return { storyUrl, instagram, invalidStoryUrl: false };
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

async function importApprovalKey(secret: string) {
  return crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign", "verify"],
  );
}

export async function signApprovalToken(
  secret: string,
  label: string,
  email: string,
  postedAt: string,
): Promise<string> {
  const key = await importApprovalKey(secret);
  const sig = await crypto.subtle.sign(
    "HMAC",
    key,
    new TextEncoder().encode(`${label}|${email}|${postedAt}`),
  );
  return Array.from(new Uint8Array(sig), (byte) =>
    byte.toString(16).padStart(2, "0"),
  ).join("");
}

export async function verifyApprovalToken(
  secret: string,
  token: string,
  label: string,
  email: string,
  postedAt: string,
): Promise<boolean> {
  if (!secret || !/^[0-9a-f]{64}$/i.test(token)) return false;
  const sigBytes = new Uint8Array(32);
  for (let i = 0; i < 32; i += 1) {
    sigBytes[i] = Number.parseInt(token.slice(i * 2, i * 2 + 2), 16);
  }
  const key = await importApprovalKey(secret);
  return crypto.subtle.verify(
    "HMAC",
    key,
    sigBytes,
    new TextEncoder().encode(`${label}|${email}|${postedAt}`),
  );
}

export interface LotteryAccess {
  label?: string;
  hash?: string;
  prizeName?: string;
}

/**
 * Returns the winner only when both the email and its emailed password match.
 * Every failed guess costs one read and one hash, so it neither burns the KV
 * list quota nor shows through timing whether an address has won.
 */
export async function authenticateWinner(
  kv: LotteryDrawKv,
  email: string,
  password: string,
) {
  const access = await readJson<LotteryAccess>(kv, `access:${email}`);
  const hash = await hashPassword(email, password);
  if (!access || access.hash !== hash) return null;

  const winners = await readWinners(kv);
  // A forced re-draw changes the winner, which retires the old password.
  const winner = winners.find(
    (w) => w.label === access.label && w.email === email,
  );
  return winner ? { winner, winners, access } : null;
}

/**
 * Notes that a winner signed in, so the owner can tell whether the invite
 * arrived. It must never stand between a winner and their prize.
 */
export async function recordSignIn(
  kv: LotteryDrawKv,
  winner: LotteryWinner,
  now = new Date(),
) {
  try {
    const key = `seen:${winner.label}`;
    const stored = await readJson<{
      email?: string;
      firstAt?: string;
      count?: number;
    }>(kv, key);
    const previous = stored?.email === winner.email ? stored : null;
    await kv.put(
      key,
      JSON.stringify({
        email: winner.email,
        firstAt: previous?.firstAt ?? now.toISOString(),
        lastAt: now.toISOString(),
        count: (previous?.count ?? 0) + 1,
      }),
    );
  } catch (error) {
    console.warn("Xmas Lottery sign-in was not recorded", error);
  }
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

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export interface StoryClaimNotificationInput {
  apiKey: string;
  approvalSecret: string;
  notifyEmail: string;
  inbox: string;
  origin: string;
  label: string;
  winnerEmail: string;
  prizeName: string;
  storyUrl?: string;
  instagram?: string;
  postedAt: string;
  hasQueuedPrize: boolean;
  fetchImpl?: typeof fetch;
}

/**
 * Sends a review email via AgentMail with a signed one-tap approval link so
 * the owner can check the Instagram story and release the voucher code.
 */
export async function notifyOwnerOfStoryClaim(
  input: StoryClaimNotificationInput,
): Promise<boolean> {
  if (!input.apiKey || !input.approvalSecret) {
    console.warn(
      "Xmas Lottery notification skipped: AGENTMAIL_API_KEY or LOTTERY_APPROVAL_SECRET is not set.",
    );
    return false;
  }

  const token = await signApprovalToken(
    input.approvalSecret,
    input.label,
    input.winnerEmail,
    input.postedAt,
  );
  const approveUrl = `${input.origin}/xmas-lottery-approve?week=${encodeURIComponent(input.label)}&token=${token}`;
  const storyDisplay =
    input.storyUrl || (input.instagram ? `@${input.instagram}` : "Submitted");
  const stagedLine = input.hasQueuedPrize
    ? "A pre-loaded voucher is ready to release with one tap."
    : "No voucher is pre-loaded yet. You can paste it on the approval page.";

  const text = [
    `${input.winnerEmail} submitted their Xmas Lottery story (${input.label}).`,
    "",
    `Prize: ${input.prizeName}`,
    `Story: ${storyDisplay}`,
    input.instagram && input.storyUrl ? `Instagram: @${input.instagram}` : "",
    stagedLine,
    "",
    `Review & Approve: ${approveUrl}`,
  ]
    .filter(Boolean)
    .join("\n");

  const storyHtml = input.storyUrl
    ? `<p><strong>Story link:</strong> <a href="${escapeHtml(input.storyUrl)}">${escapeHtml(input.storyUrl)}</a></p>`
    : `<p><strong>Instagram:</strong> ${escapeHtml(storyDisplay)}</p>`;

  const html = [
    `<p><strong>${escapeHtml(input.winnerEmail)}</strong> submitted their Xmas Lottery story (<strong>${escapeHtml(input.label)}</strong>).</p>`,
    `<p><strong>Prize:</strong> ${escapeHtml(input.prizeName)}</p>`,
    storyHtml,
    `<p>${escapeHtml(stagedLine)}</p>`,
    `<p><a href="${escapeHtml(approveUrl)}" style="display:inline-block;padding:12px 20px;background:#ea9922;color:#ffffff;text-decoration:none;border-radius:10px;font-weight:700;">Review &amp; Approve Voucher</a></p>`,
    `<p style="color:#666;font-size:13px;">Or open: ${escapeHtml(approveUrl)}</p>`,
  ].join("");

  const fetchImpl = input.fetchImpl ?? fetch;
  try {
    const res = await fetchImpl(
      `https://api.agentmail.to/v0/inboxes/${encodeURIComponent(input.inbox)}/messages/send`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${input.apiKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          to: [input.notifyEmail],
          subject: `[Bike Challenge] Story to approve (${input.label})`,
          text,
          html,
        }),
        signal: AbortSignal.timeout(10000),
      },
    );
    if (!res.ok) {
      console.warn(
        `Xmas Lottery AgentMail notification failed: HTTP ${res.status}`,
      );
      return false;
    }
    return true;
  } catch (error) {
    console.warn("Xmas Lottery AgentMail notification failed", error);
    return false;
  }
}

export interface AuthorizedApproval {
  kv: LotteryDrawKv;
  label: string;
  winnerEmail: string;
  prizeName: string;
  storyUrl: string | null;
  instagram: string | null;
  postedAt: string;
  queuedPrize: string | null;
  releasedPrize: string | null;
}

/**
 * Validates a signed approval link against the live winner & story claim in KV.
 */
export async function loadAuthorizedApproval(
  event: H3Event,
  rawWeek: unknown,
  rawToken: unknown,
): Promise<AuthorizedApproval> {
  const week = typeof rawWeek === "string" ? rawWeek.trim() : "";
  const token = typeof rawToken === "string" ? rawToken.trim() : "";
  const env = getLotteryEnv(event);

  if (
    !env.XMAS_LOTTERY ||
    !env.LOTTERY_APPROVAL_SECRET ||
    !/^[A-Za-z0-9-]{1,64}$/.test(week) ||
    !/^[0-9a-f]{64}$/i.test(token)
  ) {
    throw createError({
      statusCode: 401,
      statusMessage: "This approval link is invalid or expired.",
    });
  }

  const winner = await readJson<{ email?: string }>(
    env.XMAS_LOTTERY,
    `winner:${week}`,
  );
  const winnerEmail = winner?.email?.trim().toLowerCase() ?? "";
  const claim = await readJson<LotteryClaim>(env.XMAS_LOTTERY, `claim:${week}`);
  if (!winnerEmail || claim?.email !== winnerEmail || !claim.postedAt) {
    throw createError({
      statusCode: 401,
      statusMessage: "This approval link is invalid or expired.",
    });
  }

  const valid = await verifyApprovalToken(
    env.LOTTERY_APPROVAL_SECRET,
    token,
    week,
    winnerEmail,
    claim.postedAt,
  );
  if (!valid) {
    throw createError({
      statusCode: 401,
      statusMessage: "This approval link is invalid or expired.",
    });
  }

  const [access, queued, released] = await Promise.all([
    readJson<LotteryAccess>(env.XMAS_LOTTERY, `access:${winnerEmail}`),
    readJson<LotteryPrizeRecord>(env.XMAS_LOTTERY, `queued_prize:${week}`),
    readJson<LotteryPrizeRecord>(env.XMAS_LOTTERY, `prize:${week}`),
  ]);

  return {
    kv: env.XMAS_LOTTERY,
    label: week,
    winnerEmail,
    prizeName: access?.prizeName ?? "an Xmas Lottery prize",
    storyUrl: claim.storyUrl ?? null,
    instagram: claim.instagram ?? null,
    postedAt: claim.postedAt,
    queuedPrize: queued?.email === winnerEmail ? (queued.text ?? null) : null,
    releasedPrize:
      released?.email === winnerEmail ? (released.text ?? null) : null,
  };
}
