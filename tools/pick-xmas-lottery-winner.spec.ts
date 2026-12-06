import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";
import {
  describeSignIns,
  generatePassword,
  getDefaultWeekLabel,
  hashPassword,
  kvTitleForStage,
  parseArgs,
  pickRandomWinner,
  PROD_LOTTERY_KV_TITLE,
  runWinnerPick,
} from "./pick-xmas-lottery-winner.mjs";
import { hashPassword as serverHash } from "../server/utils/xmasLottery";

describe("pick-xmas-lottery-winner", () => {
  it("parses CLI flags and computes ISO week labels", () => {
    expect(getDefaultWeekLabel(new Date("2026-11-23T12:00:00Z"))).toBe(
      "2026-W48",
    );
    expect(kvTitleForStage("prod")).toBe(PROD_LOTTERY_KV_TITLE);
    expect(kvTitleForStage("pr-21")).toBe("bike-challenge-XmasLottery-pr-21");

    const parsed = parseArgs([
      "--week",
      "2026-W49",
      "--stage",
      "pr-21",
      "--dry-run",
      "--json",
    ]);
    expect(parsed.week).toBe("2026-W49");
    expect(parsed.stage).toBe("pr-21");
    expect(parsed.dryRun).toBe(true);
    expect(parsed.json).toBe(true);
  });

  it("deduplicates entries and excludes past winners so each winner wins at most once", () => {
    const entries = [
      { email: "Alice@Example.com" },
      { email: "alice@example.com" },
      { email: "bob@example.com" },
      { email: "charlie@example.com" },
    ];
    const pastWinners = [{ week: "2026-W47", email: "alice@example.com" }];

    const res = pickRandomWinner(entries, pastWinners, () => 1);
    expect(res).toEqual({
      winner: "charlie@example.com",
      totalEntries: 3,
      excludedWinnersCount: 1,
      eligiblePoolSize: 2,
    });
  });

  it("supports picking from a local JSON file and refuses double-draws without --force", async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "xmas-lottery-test-"));
    const poolPath = path.join(tmpDir, "pool.json");
    fs.writeFileSync(
      poolPath,
      JSON.stringify({
        entries: [{ email: "one@test.com" }, { email: "two@test.com" }],
        winners: [{ week: "2026-W48", email: "one@test.com" }],
      }),
    );

    try {
      const already = await runWinnerPick({
        week: "2026-W48",
        file: poolPath,
        dryRun: true,
        force: false,
      });
      expect(already.mode).toBe("already-drawn");
      expect(already.winner).toBe("one@test.com");

      const nextWeek = await runWinnerPick(
        {
          week: "2026-W49",
          file: poolPath,
          dryRun: true,
          force: false,
        },
        {
          randomIndexFn: () => 0,
          now: new Date("2026-11-30T10:00:00Z"),
        },
      );
      expect(nextWeek).toMatchObject({
        ok: true,
        mode: "dry-run",
        persisted: false,
        email: "two@test.com",
        week: "2026-W49",
        eligiblePoolSize: 1,
        totalEntries: 2,
        excludedWinnersCount: 1,
      });

      const forcedRedraw = await runWinnerPick(
        {
          week: "2026-W48",
          file: poolPath,
          dryRun: true,
          force: true,
        },
        {
          randomIndexFn: () => 0,
          now: new Date("2026-11-30T10:00:00Z"),
        },
      );
      expect(forcedRedraw.mode).toBe("dry-run");
      expect(forcedRedraw.email).toBe("two@test.com");

      const listed = await runWinnerPick({
        week: "2026-W48",
        file: poolPath,
        listWinners: true,
      });
      expect(listed).toEqual({
        ok: true,
        mode: "list-winners",
        winners: [{ week: "2026-W48", email: "one@test.com" }],
        totalEntries: 2,
      });

      const exhaustedPath = path.join(tmpDir, "exhausted.json");
      fs.writeFileSync(
        exhaustedPath,
        JSON.stringify({
          entries: [{ email: "one@test.com" }],
          winners: [{ week: "2026-W48", email: "one@test.com" }],
        }),
      );
      await expect(
        runWinnerPick({
          week: "2026-W49",
          file: exhaustedPath,
          dryRun: true,
          force: false,
        }),
      ).rejects.toThrow(/No eligible entrants left/);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it("reads entries & past winners from Cloudflare KV and persists new weekly winner", async () => {
    const putBodies = [];
    const fetchMock = vi
      .fn()
      // 1. list KV namespaces
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({
          success: true,
          result: [{ id: "kv-lottery-prod", title: PROD_LOTTERY_KV_TITLE }],
          result_info: { total_pages: 1 },
        }),
      })
      // 2. list entry: keys
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({
          success: true,
          result: [
            { name: "entry:winner1@example.com" },
            { name: "entry:rider2@example.com" },
          ],
          result_info: {},
        }),
      })
      // 3. list winner: keys
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({
          success: true,
          result: [{ name: "winner:2026-W47" }],
          result_info: {},
        }),
      })
      // 4. get winner:2026-W47 value
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        text: async () =>
          JSON.stringify({
            email: "winner1@example.com",
            week: "2026-W47",
          }),
      })
      // 5. put winner:2026-W48 value
      .mockImplementationOnce(async (_url, init) => {
        putBodies.push(JSON.parse(init.body));
        return {
          ok: true,
          status: 200,
          json: async () => ({ success: true }),
        };
      });

    const result = await runWinnerPick(
      {
        week: "2026-W48",
        stage: "prod",
        dryRun: false,
        force: false,
      },
      {
        accountId: "acct",
        apiToken: "tok",
        fetchImpl: fetchMock,
        randomIndexFn: () => 0,
        now: new Date("2026-11-23T18:30:00Z"),
      },
    );

    expect(result).toEqual({
      ok: true,
      mode: "drawn",
      persisted: true,
      email: "rider2@example.com",
      week: "2026-W48",
      pickedAt: "2026-11-23T18:30:00.000Z",
      eligiblePoolSize: 1,
      totalEntries: 2,
      excludedWinnersCount: 1,
    });
    expect(putBodies).toHaveLength(1);
    expect(putBodies[0]).toMatchObject({
      email: "rider2@example.com",
      week: "2026-W48",
    });
  });

  it("saves a prize for a recorded winner and rejects unknown labels", async () => {
    expect(() => parseArgs(["--set-prize", "Cap"])).toThrow("--week");

    const writes: { url: string; body: string }[] = [];
    const fetchImpl = vi.fn(async (url: string, init?: RequestInit) => {
      if (init?.method === "PUT") {
        writes.push({ url, body: String(init.body) });
      }
      const body = url.includes("/keys?")
        ? {
            success: true,
            result: url.includes("winner") ? [{ name: "winner:2026-W49" }] : [],
          }
        : { success: true, email: "alice@example.com" };
      return new Response(JSON.stringify(body));
    });
    const deps = {
      accountId: "acc",
      apiToken: "token",
      fetchImpl: fetchImpl as unknown as typeof fetch,
    };
    const opts = parseArgs(["--week", "2026-W49", "--set-prize", "Cap"]);

    await expect(
      runWinnerPick({ ...opts, kvId: "ns" }, deps),
    ).resolves.toMatchObject({ mode: "set-prize", persisted: true });
    expect(writes).toHaveLength(1);
    expect(writes[0]!.url).toContain("prize%3A2026-W49");
    expect(JSON.parse(writes[0]!.body).text).toBe("Cap");

    await expect(
      runWinnerPick({ ...opts, kvId: "ns", week: "2026-W50" }, deps),
    ).rejects.toThrow("No winner is recorded");
    expect(writes).toHaveLength(1);

    const stagedOpts = parseArgs([
      "--week",
      "2026-W49",
      "--stage-prize",
      "STAGED-CODE",
    ]);
    await expect(
      runWinnerPick({ ...stagedOpts, kvId: "ns" }, deps),
    ).resolves.toMatchObject({ mode: "stage-prize", persisted: true });
    expect(writes).toHaveLength(2);
    expect(writes[1]!.url).toContain("queued_prize%3A2026-W49");
    expect(JSON.parse(writes[1]!.body).text).toBe("STAGED-CODE");
  });

  it("describes whether a winner has signed in", () => {
    expect(describeSignIns(null)).toBe("no sign-in recorded");
    expect(describeSignIns({ count: 2, firstAt: "a", lastAt: "b" })).toBe(
      "signed in 2x (first a, last b)",
    );
  });

  it("refuses commands that could draw or write by accident", () => {
    const week = ["--week", "2026-W49"];
    expect(() => parseArgs([...week, "--set-prize", "--dry-run"])).toThrow(
      "Unknown or incomplete",
    );
    expect(() => parseArgs(["--week", "--invite"])).toThrow(
      "Unknown or incomplete",
    );
    expect(() => parseArgs([...week, "--prize-name", "Cap"])).toThrow(
      "only works with --invite",
    );
    expect(() =>
      parseArgs([...week, "--set-prize", "Cap", "--list-winners"]),
    ).toThrow("only one of");
  });

  it("creates a winner password and stores only its hash", async () => {
    expect(() => parseArgs(["--invite", "--week", "2026-W49"])).toThrow(
      "--prize-name",
    );
    expect(generatePassword(() => 0)).toBe("AAAA-AAAA-AAAA");
    expect(hashPassword("a@b.com", "abcd-efgh")).toBe(
      await serverHash("a@b.com", "ABCD EFGH"),
    );

    const writes: string[] = [];
    const fetchImpl = vi.fn(async (url: string, init?: RequestInit) => {
      if (init?.method === "PUT") writes.push(String(init.body));
      const body = url.includes("/keys?")
        ? {
            success: true,
            result: url.includes("winner") ? [{ name: "winner:2026-W49" }] : [],
          }
        : { success: true, email: "alice@example.com" };
      return new Response(JSON.stringify(body));
    });
    const opts = parseArgs([
      "--week",
      "2026-W49",
      "--invite",
      "--prize-name",
      "1 year of Komoot",
    ]);
    const result = await runWinnerPick(
      { ...opts, kvId: "ns" },
      {
        accountId: "acc",
        apiToken: "token",
        fetchImpl: fetchImpl as unknown as typeof fetch,
      },
    );

    expect(result).toMatchObject({ mode: "invite", to: "alice@example.com" });
    const { password, body } = result as { password: string; body: string };
    expect(body).toContain(password);
    expect(writes).toHaveLength(1);
    expect(JSON.parse(writes[0]!).label).toBe("2026-W49");
    await runWinnerPick(
      { ...opts, kvId: "ns", dryRun: true },
      {
        accountId: "acc",
        apiToken: "token",
        fetchImpl: fetchImpl as unknown as typeof fetch,
      },
    );
    expect(writes).toHaveLength(1);
    expect(writes[0]).not.toContain(password);
    expect(JSON.parse(writes[0]!).hash).toBe(
      hashPassword("alice@example.com", password),
    );
  });
});
