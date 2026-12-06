import { defineEventHandler, getQuery, setResponseHeader } from "h3";
import { loadAuthorizedApproval } from "../../utils/xmasLottery";

export default defineEventHandler(async (event) => {
  setResponseHeader(event, "Cache-Control", "no-store");
  const query = getQuery(event);
  const approval = await loadAuthorizedApproval(event, query.week, query.token);

  return {
    ok: true,
    week: approval.label,
    winnerEmail: approval.winnerEmail,
    prizeName: approval.prizeName,
    storyUrl: approval.storyUrl,
    instagram: approval.instagram,
    postedAt: approval.postedAt,
    queuedPrize: approval.queuedPrize,
    releasedPrize: approval.releasedPrize,
  };
});
