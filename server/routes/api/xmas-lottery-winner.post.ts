import {
  createError,
  defineEventHandler,
  readBody,
  setResponseHeader,
} from "h3";
import {
  authenticateWinner,
  buildDrawPool,
  DEFAULT_AGENTMAIL_INBOX,
  DEFAULT_NOTIFY_EMAIL,
  getLotteryEnv,
  getSafeRequestOrigin,
  notifyOwnerOfStoryClaim,
  parseStorySubmission,
  readJson,
  recordSignIn,
  type LotteryClaim,
  type LotteryPrizeRecord,
} from "../../utils/xmasLottery";

type WinnerBody = Partial<
  Record<
    "email" | "password" | "posted" | "instagram" | "storyUrl" | "poll",
    unknown
  >
>;

const asText = (value: unknown) =>
  typeof value === "string" ? value.trim() : "";

export default defineEventHandler(async (event) => {
  setResponseHeader(event, "Cache-Control", "no-store");
  const body = (await readBody<WinnerBody>(event)) || {};
  const email = asText(body.email).toLowerCase();
  const password = asText(body.password);

  const env = getLotteryEnv(event);
  const kv = env.XMAS_LOTTERY;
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
  if (body.poll !== true) {
    await recordSignIn(kv, winner);
  }
  // Claims and vouchers only count for the person they were written for, so
  // nothing carries over to a new winner after a forced re-draw.
  const prize = await readJson<LotteryPrizeRecord>(kv, `prize:${winner.label}`);
  const voucher = prize?.email === email ? (prize.text ?? null) : null;

  const claimKey = `claim:${winner.label}`;
  const stored = await readJson<LotteryClaim>(kv, claimKey);
  let claim = stored?.email === email ? stored : null;

  if (body.posted === true && !voucher) {
    const parsed = parseStorySubmission(
      asText(body.storyUrl),
      asText(body.instagram),
    );
    if (parsed.invalidStoryUrl) {
      throw createError({
        statusCode: 400,
        statusMessage:
          "Enter a valid https:// Instagram story link or your @username.",
      });
    }
    if (parsed.storyUrl || parsed.instagram) {
      const hasStoryUrlField = typeof body.storyUrl === "string";
      const nextStoryUrl =
        parsed.storyUrl || (hasStoryUrlField ? undefined : claim?.storyUrl);
      const nextInstagram = parsed.instagram || claim?.instagram;
      const changed =
        claim === null ||
        claim.storyUrl !== nextStoryUrl ||
        claim.instagram !== nextInstagram;
      const postedAt = claim?.postedAt ?? new Date().toISOString();

      claim = {
        email,
        postedAt,
        ...(claim?.notifiedAt ? { notifiedAt: claim.notifiedAt } : {}),
        ...(nextStoryUrl ? { storyUrl: nextStoryUrl } : {}),
        ...(nextInstagram ? { instagram: nextInstagram } : {}),
      };
      if (changed) {
        await kv.put(claimKey, JSON.stringify(claim));
      }
      if (changed || !claim.notifiedAt) {
        const queued = await readJson<LotteryPrizeRecord>(
          kv,
          `queued_prize:${winner.label}`,
        );
        const notified = await notifyOwnerOfStoryClaim({
          apiKey: env.AGENTMAIL_API_KEY ?? "",
          approvalSecret: env.LOTTERY_APPROVAL_SECRET ?? "",
          notifyEmail: env.LOTTERY_NOTIFY_EMAIL ?? DEFAULT_NOTIFY_EMAIL,
          inbox: env.LOTTERY_AGENTMAIL_INBOX ?? DEFAULT_AGENTMAIL_INBOX,
          origin: getSafeRequestOrigin(event),
          label: winner.label,
          winnerEmail: email,
          prizeName: access.prizeName ?? "an Xmas Lottery prize",
          storyUrl: claim.storyUrl,
          instagram: claim.instagram,
          postedAt,
          hasQueuedPrize: Boolean(
            queued?.email === email && queued.text?.trim(),
          ),
        });
        if (notified) {
          claim = { ...claim, notifiedAt: new Date().toISOString() };
          await kv.put(claimKey, JSON.stringify(claim));
        }
      }
    }
  }

  return {
    ok: true,
    week: winner.label.slice(0, 8),
    prizeName: access.prizeName ?? "an Xmas Lottery prize",
    posted: claim !== null,
    storyUrl: claim?.storyUrl ?? null,
    instagram: claim?.instagram ?? null,
    voucher,
    draw: await buildDrawPool(kv, winner, winners),
  };
});
