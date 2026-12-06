import { beforeEach, describe, expect, it, vi } from "vitest";
import type { H3Event } from "h3";
import { signApprovalToken } from "../../utils/xmasLottery";
import getHandler from "./xmas-lottery-approve.get";
import postHandler from "./xmas-lottery-approve.post";

vi.mock("h3", async () => {
  const actual = await vi.importActual<typeof import("h3")>("h3");
  return {
    ...actual,
    getQuery: vi.fn(),
    readBody: vi.fn(),
    setResponseHeader: vi.fn(),
  };
});

function fakeApprovalEvent(secret = "test-secret") {
  const postedAt = "2026-12-06T07:00:00.000Z";
  const store = new Map<string, string>([
    [
      "winner:2026-W49",
      JSON.stringify({
        email: "idona5151@gmail.com",
        pickedAt: "2026-12-04T17:22:01Z",
      }),
    ],
    [
      "access:idona5151@gmail.com",
      JSON.stringify({ label: "2026-W49", prizeName: "1 year of Komoot" }),
    ],
    [
      "claim:2026-W49",
      JSON.stringify({
        email: "idona5151@gmail.com",
        postedAt,
        storyUrl: "https://www.instagram.com/stories/idona/999/",
        instagram: "idona",
      }),
    ],
    [
      "queued_prize:2026-W49",
      JSON.stringify({
        email: "idona5151@gmail.com",
        text: "https://www.komoot.com/gift?code=YEAR1",
      }),
    ],
  ]);

  const kv = {
    get: vi.fn(async (key: string) => store.get(key) ?? null),
    put: vi.fn(async (key: string, value: string) => {
      store.set(key, value);
    }),
    list: vi.fn(),
  };

  const event = {
    context: {
      cloudflare: {
        env: { XMAS_LOTTERY: kv, LOTTERY_APPROVAL_SECRET: secret },
      },
    },
  } as unknown as H3Event;

  return { event, kv, store, postedAt, secret };
}

describe("GET & POST /api/xmas-lottery-approve", () => {
  beforeEach(() => vi.clearAllMocks());

  it("rejects invalid or missing tokens with 401", async () => {
    const { getQuery, readBody } = await import("h3");
    const { event, kv } = fakeApprovalEvent();

    vi.mocked(getQuery).mockReturnValueOnce({ week: "2026-W49", token: "bad" });
    await expect(getHandler(event)).rejects.toMatchObject({ statusCode: 401 });

    // Oversized or malformed week labels are rejected before touching KV.
    vi.mocked(getQuery).mockReturnValueOnce({
      week: "x".repeat(520),
      token: "0".repeat(64),
    });
    await expect(getHandler(event)).rejects.toMatchObject({ statusCode: 401 });
    expect(kv.get).not.toHaveBeenCalled();

    vi.mocked(readBody).mockResolvedValueOnce({
      week: "2026-W49",
      token: "0".repeat(64),
      prize: "X",
    });
    await expect(postHandler(event)).rejects.toMatchObject({ statusCode: 401 });
  });

  it("reads details and releases the staged or custom voucher with a valid token", async () => {
    const { getQuery, readBody } = await import("h3");
    const { event, store, postedAt, secret } = fakeApprovalEvent();
    const token = await signApprovalToken(
      secret,
      "2026-W49",
      "idona5151@gmail.com",
      postedAt,
    );

    vi.mocked(getQuery).mockReturnValueOnce({ week: "2026-W49", token });
    const details = await getHandler(event);
    expect(details).toEqual({
      ok: true,
      week: "2026-W49",
      winnerEmail: "idona5151@gmail.com",
      prizeName: "1 year of Komoot",
      storyUrl: "https://www.instagram.com/stories/idona/999/",
      instagram: "idona",
      postedAt,
      queuedPrize: "https://www.komoot.com/gift?code=YEAR1",
      releasedPrize: null,
    });

    vi.mocked(readBody).mockResolvedValueOnce({ week: "2026-W49", token });
    const approved = await postHandler(event);
    expect(approved).toEqual({
      ok: true,
      week: "2026-W49",
      winnerEmail: "idona5151@gmail.com",
      prize: "https://www.komoot.com/gift?code=YEAR1",
    });
    expect(JSON.parse(store.get("prize:2026-W49")!).text).toBe(
      "https://www.komoot.com/gift?code=YEAR1",
    );

    // Rejects empty voucher when no queued prize exists.
    store.delete("queued_prize:2026-W49");
    vi.mocked(readBody).mockResolvedValueOnce({
      week: "2026-W49",
      token,
      prize: "   ",
    });
    await expect(postHandler(event)).rejects.toMatchObject({ statusCode: 400 });
  });
});
