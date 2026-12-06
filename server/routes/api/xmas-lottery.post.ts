import {
  createError,
  defineEventHandler,
  readBody,
  setResponseStatus,
} from "h3";

interface LotteryEntryBody {
  name?: string;
  email?: string;
  community?: string;
}

interface LotteryKvBinding {
  get: (key: string) => Promise<string | null>;
  put: (key: string, value: string) => Promise<void>;
}

export const LOTTERY_COMMUNITIES = [
  "Bike Challenge Community",
  "Cycling Culture Club",
] as const;

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const MAX_NAME_LENGTH = 120;
const MAX_EMAIL_LENGTH = 254;
const MAX_KV_KEY_BYTES = 512;
const textEncoder = new TextEncoder();
const devLotteryEntries = new Map<string, string>();

/**
 * Clears the in-memory fallback lottery store used during local dev/tests.
 */
export function resetDevLotteryEntries() {
  devLotteryEntries.clear();
}

export default defineEventHandler(async (event) => {
  const body = (await readBody<LotteryEntryBody>(event)) || {};
  const name = String(body.name || "").trim();
  const email = String(body.email || "")
    .trim()
    .toLowerCase();
  const community = String(body.community || "").trim();
  const entryKey = `entry:${email}`;

  if (!name || name.length > MAX_NAME_LENGTH) {
    throw createError({
      statusCode: 400,
      statusMessage: "Your name is required.",
    });
  }

  if (
    !email ||
    email.length > MAX_EMAIL_LENGTH ||
    textEncoder.encode(entryKey).byteLength > MAX_KV_KEY_BYTES ||
    !EMAIL_PATTERN.test(email)
  ) {
    throw createError({
      statusCode: 400,
      statusMessage: "A valid email address is required.",
    });
  }

  if (
    !LOTTERY_COMMUNITIES.includes(
      community as (typeof LOTTERY_COMMUNITIES)[number],
    )
  ) {
    throw createError({
      statusCode: 400,
      statusMessage: "Please select a valid community.",
    });
  }

  const cfEnv = (
    event.context as {
      cloudflare?: {
        env?: {
          XMAS_LOTTERY?: LotteryKvBinding;
        };
      };
    }
  )?.cloudflare?.env;

  const kv = cfEnv?.XMAS_LOTTERY;

  if (kv) {
    const existing = await kv.get(entryKey);
    if (existing !== null) {
      throw createError({
        statusCode: 409,
        statusMessage: "This email is already entered in the Xmas Lottery.",
      });
    }
  } else if (devLotteryEntries.has(entryKey)) {
    throw createError({
      statusCode: 409,
      statusMessage: "This email is already entered in the Xmas Lottery.",
    });
  }

  const record = {
    name,
    email,
    community,
    submittedAt: new Date().toISOString(),
  };
  const serialized = JSON.stringify(record);

  if (kv) {
    await kv.put(entryKey, serialized);
  } else {
    devLotteryEntries.set(entryKey, serialized);
  }

  setResponseStatus(event, 200);
  return {
    ok: true,
    message: "You're in the Xmas Lottery!",
    entry: record,
  };
});
