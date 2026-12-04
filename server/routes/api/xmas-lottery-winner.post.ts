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
} from "../../utils/xmasLottery";

interface WinnerBody {
  email?: string;
  password?: string;
  posted?: boolean;
  instagram?: string;
}

interface ClaimRecord {
  email?: string;
  postedAt?: string;
  instagram?: string;
}

export default defineEventHandler(async (event) => {
  setResponseHeader(event, "Cache-Control", "no-store");
  const body = (await readBody<WinnerBody>(event)) || {};
  const email = String(body.email || "")
    .trim()
    .toLowerCase();
  const password = String(body.password || "").trim();

  const kv = getLotteryKv(event);
  const match =
    kv && email && email.length <= 254 && password && password.length <= 64
      ? await authenticateWinner(kv, email, password)
      : null;

  // One message for every failure, so it never confirms who has won.
  if (!kv || !match) {
    throw createError({
      statusCode: 401,
      statusMessage: "That email or password is not right.",
    });
  }

  const { winner, winners, access } = match;
  const claimKey = `claim:${winner.label}`;
  const stored = await readJson<ClaimRecord>(kv, claimKey);
  let claim = stored?.email === email ? stored : null;

  if (body.posted === true && !claim) {
    claim = {
      email,
      postedAt: new Date().toISOString(),
      instagram: String(body.instagram || "")
        .replace(/[^A-Za-z0-9._]/g, "")
        .slice(0, 30),
    };
    await kv.put(claimKey, JSON.stringify(claim));
  }

  const voucher = await readJson<{ text?: string }>(
    kv,
    `prize:${winner.label}`,
  );

  return {
    ok: true,
    week: winner.label.slice(0, 8),
    prizeName: access.prizeName ?? "an Xmas Lottery prize",
    posted: claim !== null,
    voucher: voucher?.text ?? null,
    draw: await buildDrawPool(kv, winner, winners),
  };
});
