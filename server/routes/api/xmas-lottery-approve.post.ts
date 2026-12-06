import {
  createError,
  defineEventHandler,
  readBody,
  setResponseHeader,
} from "h3";
import { loadAuthorizedApproval } from "../../utils/xmasLottery";

type ApproveBody = Partial<Record<"week" | "token" | "prize", unknown>>;

export default defineEventHandler(async (event) => {
  setResponseHeader(event, "Cache-Control", "no-store");
  const body = (await readBody<ApproveBody>(event)) || {};
  const approval = await loadAuthorizedApproval(event, body.week, body.token);

  const submittedPrize =
    typeof body.prize === "string" ? body.prize.trim() : "";
  const prizeText = submittedPrize || approval.queuedPrize || "";

  if (!prizeText) {
    throw createError({
      statusCode: 400,
      statusMessage: "Enter the voucher link or code to release.",
    });
  }

  const nowIso = new Date().toISOString();
  await approval.kv.put(
    `prize:${approval.label}`,
    JSON.stringify({
      email: approval.winnerEmail,
      text: prizeText,
      updatedAt: nowIso,
      approvedAt: nowIso,
    }),
  );

  return {
    ok: true,
    week: approval.label,
    winnerEmail: approval.winnerEmail,
    prize: prizeText,
  };
});
