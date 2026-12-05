import {
  createError,
  defineEventHandler,
  readBody,
  setResponseHeader,
} from "h3";
import {
  authenticateWinner,
  buildDrawPool,
  getLotteryKv,
  readJson,
  recordSignIn,
} from "../../utils/xmasLottery";

type WinnerBody = Partial<
  Record<"email" | "password" | "posted" | "instagram", unknown>
>;

interface ClaimRecord {
  email?: string;
  postedAt?: string;
  instagram?: string;
}

const asText = (value: unknown) =>
  typeof value === "string" ? value.trim() : "";

export default defineEventHandler(async (event) => {
  setResponseHeader(event, "Cache-Control", "no-store");
  const body = (await readBody<WinnerBody>(event)) || {};
  const email = asText(body.email).toLowerCase();
  const password = asText(body.password);

  const kv = getLotteryKv(event);
  // KV keys are capped at 512 bytes, so oversized input never reaches a read.
  const usable =
    email !== "" &&
    new TextEncoder().encode(email).byteLength <= 400 &&
    password !== "" &&
    password.length <= 64;
  const match =
    kv && usable ? await authenticateWinner(kv, email, password) : null;

  // One message for every failure, so it never confirms who has won.
  if (!kv || !match) {
    throw createError({
      statusCode: 401,
      statusMessage: "That email or password is not right.",
    });
  }

  const { winner, winners, access } = match;
  await recordSignIn(kv, winner);
  // Claims and vouchers only count for the person they were written for, so
  // nothing carries over to a new winner after a forced re-draw.
  const prize = await readJson<{ email?: string; text?: string }>(
    kv,
    `prize:${winner.label}`,
  );
  const voucher = prize?.email === email ? (prize.text ?? null) : null;

  const claimKey = `claim:${winner.label}`;
  const stored = await readJson<ClaimRecord>(kv, claimKey);
  let claim = stored?.email === email ? stored : null;

  const instagram = asText(body.instagram)
    .replace(/[^A-Za-z0-9._]/g, "")
    .slice(0, 30);
  // A mistyped username can be corrected until the voucher is released.
  if (body.posted === true && instagram && !voucher) {
    claim = {
      email,
      postedAt: claim?.postedAt ?? new Date().toISOString(),
      instagram,
    };
    await kv.put(claimKey, JSON.stringify(claim));
  }

  return {
    ok: true,
    week: winner.label.slice(0, 8),
    prizeName: access.prizeName ?? "an Xmas Lottery prize",
    posted: claim !== null,
    voucher,
    draw: await buildDrawPool(kv, winner, winners),
  };
});
