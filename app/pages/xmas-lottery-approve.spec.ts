import { afterEach, describe, expect, it, vi } from "vitest";
import { mountSuspended, registerEndpoint } from "@nuxt/test-utils/runtime";
import { createError, readBody } from "h3";
import ApprovePage from "./xmas-lottery-approve.vue";

let getStatus = 200;
let lastApprovedPrize: string | null = null;

registerEndpoint("/api/xmas-lottery-approve", {
  method: "GET",
  handler: async () => {
    if (getStatus !== 200) throw createError({ statusCode: getStatus });
    return {
      ok: true,
      week: "2026-W49",
      winnerEmail: "idona5151@gmail.com",
      prizeName: "1 year of Komoot",
      storyUrl: "https://www.instagram.com/stories/idona/999/",
      instagram: "idona",
      postedAt: "2026-12-06T07:00:00.000Z",
      queuedPrize: "https://www.komoot.com/gift?code=YEAR1",
      releasedPrize: null,
    };
  },
});

registerEndpoint("/api/xmas-lottery-approve", {
  method: "POST",
  handler: async (event) => {
    const body = (await readBody(event)) as { prize?: string };
    lastApprovedPrize = body.prize ?? null;
    return {
      ok: true,
      week: "2026-W49",
      winnerEmail: "idona5151@gmail.com",
      prize: lastApprovedPrize,
    };
  },
});

describe("XmasLotteryApprovePage (/xmas-lottery-approve)", () => {
  afterEach(() => {
    getStatus = 200;
    lastApprovedPrize = null;
    vi.restoreAllMocks();
  });

  it("prompts for an email link when week or token query params are missing", async () => {
    const wrapper = await mountSuspended(ApprovePage, {
      route: "/xmas-lottery-approve",
    });
    await vi.waitFor(() =>
      expect(wrapper.find(".approve-card__error").text()).toContain(
        "Open the approval link",
      ),
    );
    wrapper.unmount();
  });

  it("shows an error for an invalid approval token", async () => {
    getStatus = 401;
    const wrapper = await mountSuspended(ApprovePage, {
      route: "/xmas-lottery-approve?week=2026-W49&token=bad",
    });
    await vi.waitFor(() =>
      expect(wrapper.find(".approve-card__error").text()).toBe(
        "This approval link is invalid or expired.",
      ),
    );
    wrapper.unmount();
  });

  it("shows the story link, pre-fills staged voucher, and approves on click", async () => {
    const wrapper = await mountSuspended(ApprovePage, {
      route: `/xmas-lottery-approve?week=2026-W49&token=${"a".repeat(64)}`,
    });
    await vi.waitFor(() =>
      expect(wrapper.find("a.approve-card__story-link").exists()).toBe(true),
    );
    expect(wrapper.find("a.approve-card__story-link").attributes("href")).toBe(
      "https://www.instagram.com/stories/idona/999/",
    );
    expect(
      (wrapper.find("#approve-prize").element as HTMLInputElement).value,
    ).toBe("https://www.komoot.com/gift?code=YEAR1");

    await wrapper.find("form.approve-card__form").trigger("submit.prevent");
    await vi.waitFor(() =>
      expect(wrapper.find(".approve-card__success").text()).toContain(
        "Approved! idona5151@gmail.com",
      ),
    );
    expect(lastApprovedPrize).toBe("https://www.komoot.com/gift?code=YEAR1");
    wrapper.unmount();
  });
});
