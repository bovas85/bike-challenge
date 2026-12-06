import { beforeEach, describe, expect, it, vi } from "vitest";
import type { H3Event } from "h3";
import { hashPassword, maskEmail } from "../../utils/xmasLottery";
import handler from "./xmas-lottery-winner.post";

vi.mock("h3", async () => {
  const actual = await vi.importActual<typeof import("h3")>("h3");
  return { ...actual, readBody: vi.fn(), setResponseHeader: vi.fn() };
});

const entry = (day: number) => ({ submittedAt: `2026-12-0${day}T10:00:00Z` });
const win = (email: string, pickedAt: string) => ({ email, pickedAt });

async function fakeEvent() {
  const records = {
    "entry:alice@example.com": entry(2),
    "entry:bob@example.com": entry(3),
    "entry:carol@example.com": entry(3),
    "entry:late@example.com": entry(9),
    "winner:2026-W49": win("carol@example.com", "2026-12-04T17:00:00Z"),
    "winner:2026-W49-2": win("alice@example.com", "2026-12-04T17:01:00Z"),
    "access:alice@example.com": {
      label: "2026-W49-2",
      hash: await hashPassword("alice@example.com", "ABCD-EFGH-JKMN"),
      prizeName: "1 year of Komoot",
    },
  };
  const store = new Map(
    Object.entries(records).map(([key, value]) => [key, JSON.stringify(value)]),
  );
  const kv = {
    get: vi.fn(async (key: string) => store.get(key) ?? null),
    put: vi.fn(async (key: string, value: string) => {
      store.set(key, value);
    }),
    // Pages one key at a time to exercise cursor handling.
    list: vi.fn(
      async ({ prefix, cursor }: { prefix: string; cursor?: string }) => {
        const names = [...store.keys()].filter((k) => k.startsWith(prefix));
        const index = Number(cursor ?? 0);
        return {
          keys: names.slice(index, index + 1).map((name) => ({ name })),
          list_complete: index + 1 >= names.length,
          cursor: String(index + 1),
        };
      },
    ),
  };
  const event = {
    context: { cloudflare: { env: { XMAS_LOTTERY: kv } } },
  } as unknown as H3Event;
  return { event, kv, store };
}

const writesExceptSignIns = (kv: { put: { mock: { calls: string[][] } } }) =>
  kv.put.mock.calls.filter(([key]) => !key!.startsWith("seen:"));

async function send(event: H3Event, body: Record<string, unknown>) {
  const { readBody } = await import("h3");
  vi.mocked(readBody).mockResolvedValueOnce(body);
  return handler(event);
}

const valid = { email: " Alice@Example.com ", password: "abcd efgh jkmn" };

describe("POST /api/xmas-lottery-winner", () => {
  beforeEach(() => vi.clearAllMocks());

  it("masks names without revealing short local parts or domains", () => {
    expect(maskEmail("alice@example.com")).toBe("ali•••••");
    expect(maskEmail("bob@example.com")).toBe("b•••••");
  });

  it("gives the matching winner their masked draw pool and no emails", async () => {
    const { event, kv } = await fakeEvent();
    const result = await send(event, valid);

    // The earlier winner and the late entry were not in this winner's pool.
    expect(result).toEqual({
      ok: true,
      week: "2026-W49",
      prizeName: "1 year of Komoot",
      posted: false,
      storyUrl: null,
      instagram: null,
      voucher: null,
      draw: {
        entries: ["ali•••••", "b•••••"],
        winnerIndex: 0,
        winnerName: "ali•••••",
      },
    });
    expect(JSON.stringify(result)).not.toContain("@");
    expect(writesExceptSignIns(kv)).toEqual([]);
  });

  it("rejects everyone else with the same 401", async () => {
    const { event, kv } = await fakeEvent();
    for (const body of [
      { ...valid, password: "WRONG" },
      { ...valid, password: "" },
      { email: "bob@example.com", password: valid.password },
      // A winner who has not been invited yet has no way in.
      { email: "carol@example.com", password: valid.password },
    ]) {
      await expect(
        send(event, { ...body, posted: true }),
      ).rejects.toMatchObject({ statusCode: 401 });
    }
    await expect(
      send({ context: {} } as unknown as H3Event, valid),
    ).rejects.toMatchObject({ statusCode: 401 });
    expect(kv.put).not.toHaveBeenCalled();
  });

  it("records the story once and shows the voucher only after release", async () => {
    const { event, kv, store } = await fakeEvent();

    await expect(
      send(event, { ...valid, posted: true, instagram: "@ali.rides!" }),
    ).resolves.toMatchObject({ posted: true, voucher: null });
    expect(JSON.parse(store.get("claim:2026-W49-2")!).instagram).toBe(
      "ali.rides",
    );

    store.set(
      "prize:2026-W49-2",
      JSON.stringify({ email: "alice@example.com", text: "KOMOOT-123" }),
    );
    await expect(
      send(event, { ...valid, posted: true }),
    ).resolves.toMatchObject({ voucher: "KOMOOT-123" });
    expect(writesExceptSignIns(kv)).toHaveLength(1);
  });

  it("never hands a re-drawn winner the previous voucher or claim", async () => {
    const { event, store } = await fakeEvent();
    const other = { email: "someone@example.com" };
    store.set("claim:2026-W49-2", JSON.stringify({ ...other, instagram: "x" }));
    store.set("prize:2026-W49-2", JSON.stringify({ ...other, text: "OLD" }));
    await expect(send(event, valid)).resolves.toMatchObject({
      posted: false,
      voucher: null,
    });

    // Once the label belongs to someone else, the old password stops working.
    store.set("winner:2026-W49-2", JSON.stringify(win(other.email, "2026")));
    await expect(send(event, valid)).rejects.toMatchObject({ statusCode: 401 });
  });

  it("fails cheaply on junk input and lets a username be corrected", async () => {
    const { event, kv, store } = await fakeEvent();
    await expect(
      send(event, { email: { toString: 1 }, password: ["x"] }),
    ).rejects.toMatchObject({ statusCode: 401 });
    await expect(
      send(event, { ...valid, email: "bob@example.com" }),
    ).rejects.toMatchObject({ statusCode: 401 });
    expect(kv.get).toHaveBeenCalledTimes(1);
    expect(kv.list).not.toHaveBeenCalled();

    await expect(
      send(event, { ...valid, posted: true, instagram: "!!!" }),
    ).resolves.toMatchObject({ posted: false });
    await send(event, { ...valid, posted: true, instagram: "typo" });
    await send(event, { ...valid, posted: true, instagram: "fixed" });
    expect(JSON.parse(store.get("claim:2026-W49-2")!).instagram).toBe("fixed");
  });

  it("records sign-ins without ever blocking one", async () => {
    const { event, kv, store } = await fakeEvent();
    await send(event, valid);
    const first = JSON.parse(store.get("seen:2026-W49-2")!);
    await send(event, valid);
    expect(JSON.parse(store.get("seen:2026-W49-2")!)).toMatchObject({
      email: "alice@example.com",
      firstAt: first.firstAt,
      count: 2,
    });

    vi.spyOn(console, "warn").mockImplementation(() => {});
    kv.put.mockRejectedValue(new Error("quota"));
    await expect(send(event, valid)).resolves.toMatchObject({ ok: true });
  });

  it("saves story link, skips sign-in count on poll, and emails signed approval link", async () => {
    const { event, kv, store } = await fakeEvent();
    const env = (
      event.context as { cloudflare: { env: Record<string, unknown> } }
    ).cloudflare.env;
    env.AGENTMAIL_API_KEY = "am_test";
    env.LOTTERY_APPROVAL_SECRET = "super-secret";
    store.set(
      "queued_prize:2026-W49-2",
      JSON.stringify({ email: "alice@example.com", text: "KOMOOT-STAGED" }),
    );

    const fetchMock = vi.fn(async () => new Response("{}", { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);

    try {
      await expect(
        send(event, {
          ...valid,
          posted: true,
          storyUrl: "javascript:alert(1)",
        }),
      ).rejects.toMatchObject({ statusCode: 400 });

      const submitted = await send(event, {
        ...valid,
        posted: true,
        storyUrl: "https://www.instagram.com/stories/ali.rides/123456/",
      });
      expect(submitted).toMatchObject({
        posted: true,
        storyUrl: "https://www.instagram.com/stories/ali.rides/123456/",
        instagram: "ali.rides",
      });

      expect(fetchMock).toHaveBeenCalledTimes(1);
      const [mailUrl, mailInit] = fetchMock.mock.calls[0] as unknown as [
        string,
        RequestInit,
      ];
      expect(mailUrl).toContain("bovas85%40agentmail.to/messages/send");
      const mailBody = JSON.parse(String(mailInit.body));
      expect(mailBody.to).toEqual(["bovas85@gmail.com"]);
      expect(mailBody.text).toContain(
        "https://www.instagram.com/stories/ali.rides/123456/",
      );
      expect(mailBody.text).toContain(
        "/xmas-lottery-approve?week=2026-W49-2&token=",
      );
      expect(mailBody.text).toContain("pre-loaded voucher is ready");

      const signInBeforePoll = JSON.parse(store.get("seen:2026-W49-2")!).count;
      await send(event, { ...valid, poll: true });
      expect(JSON.parse(store.get("seen:2026-W49-2")!).count).toBe(
        signInBeforePoll,
      );
      expect(fetchMock).toHaveBeenCalledTimes(1);

      // Same story link again does not duplicate claim writes or emails.
      const claimWritesBeforeRepeat = writesExceptSignIns(kv).length;
      await send(event, {
        ...valid,
        posted: true,
        storyUrl: "https://www.instagram.com/stories/ali.rides/123456/",
      });
      expect(writesExceptSignIns(kv).length).toBe(claimWritesBeforeRepeat);
      expect(fetchMock).toHaveBeenCalledTimes(1);
      // Updating from a story link to a @handle replaces the old storyUrl.
      const updatedHandle = await send(event, {
        ...valid,
        posted: true,
        storyUrl: "@ali.updated",
      });
      expect(updatedHandle).toMatchObject({
        posted: true,
        storyUrl: null,
        instagram: "ali.updated",
      });
      expect(fetchMock).toHaveBeenCalledTimes(2);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
