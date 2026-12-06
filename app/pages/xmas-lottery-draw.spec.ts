import { afterEach, describe, expect, it, vi } from "vitest";
import { mountSuspended, registerEndpoint } from "@nuxt/test-utils/runtime";
import { createError, readBody } from "h3";
import StoryShare from "~/components/xmas-lottery/StoryShare.vue";
import DrawPage from "./xmas-lottery-draw.vue";

const area = {
  week: "2026-W49",
  prizeName: "1 year of Komoot",
  posted: false,
  storyUrl: null as string | null,
  instagram: null as string | null,
  voucher: null as string | null,
  draw: {
    entries: ["ali•••••", "ben•••••", "car•••••"],
    winnerIndex: 2,
    winnerName: "car•••••",
  },
};

let released: string | null = null;
let status = 200;
let lastBody: Record<string, unknown> | null = null;
registerEndpoint("/api/xmas-lottery-winner", {
  method: "POST",
  handler: async (event) => {
    if (status !== 200) throw createError({ statusCode: status });
    const body = (await readBody(event)) as Record<string, unknown>;
    lastBody = body;
    const rawStory =
      typeof body.storyUrl === "string" ? body.storyUrl.trim() : "";
    const isUrl = /^https:\/\//i.test(rawStory);
    return {
      ...area,
      posted: Boolean(body.posted),
      storyUrl: isUrl ? rawStory : null,
      instagram: !isUrl && rawStory ? rawStory.replace(/^@/, "") : null,
      voucher: released,
    };
  },
});

async function signIn() {
  const wrapper = await mountSuspended(DrawPage, {
    route: "/xmas-lottery-draw",
  });
  await wrapper.find("#winner-email").setValue("carol@example.com");
  await wrapper.find("#winner-password").setValue("ABCD-EFGH-JKMN");
  await wrapper.find("form.winner-page__login").trigger("submit.prevent");
  return wrapper;
}

describe("XmasLotteryDrawPage (/xmas-lottery-draw)", () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    released = null;
    status = 200;
    lastBody = null;
  });

  it("shows nothing about the draw before signing in", async () => {
    const wrapper = await mountSuspended(DrawPage, {
      route: "/xmas-lottery-draw",
    });
    expect(wrapper.find(".draw-stage").exists()).toBe(false);

    await wrapper.find("form.winner-page__login").trigger("submit.prevent");
    expect(wrapper.find(".winner-card__error").text()).toBe(
      "Enter your email and password.",
    );
  });

  it.each([
    [401, "That email or password is not right."],
    [500, "Something went wrong. Please try again."],
  ])("explains a %i response", async (code, message) => {
    status = code;
    const wrapper = await signIn();
    await vi.waitFor(() =>
      expect(wrapper.find(".winner-card__error").text()).toBe(message),
    );
    expect(wrapper.find(".draw-stage").exists()).toBe(false);
  });

  it("animates to the winner, then records the posted story", async () => {
    const wrapper = await signIn();
    await vi.waitFor(() =>
      expect(wrapper.find(".draw-stage").exists()).toBe(true),
    );
    expect(wrapper.find(".winner-page__voucher").exists()).toBe(false);

    // Date stays real: Vue ignores clicks on listeners attached "in the future".
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    await wrapper.find("button.draw-stage__button").trigger("click");
    expect(wrapper.find("button.draw-stage__button").text()).toBe("Drawing...");
    await vi.runAllTimersAsync();
    vi.useRealTimers();

    expect(wrapper.find(".draw-stage__result").text()).toBe("car••••• wins!");
    expect(wrapper.find(".draw-stage__chip--winner").text()).toBe("car•••••");

    const storyLink = "https://www.instagram.com/stories/carol.rides/12345/";
    await wrapper.find("#winner-story-url").setValue(storyLink);
    await wrapper.find("button.winner-page__posted").trigger("click");
    await vi.waitFor(() =>
      expect(wrapper.text()).toContain("Sent for approval"),
    );
    expect(lastBody?.storyUrl).toBe(storyLink);
    expect(
      wrapper.find("a.winner-page__submitted-link").attributes("href"),
    ).toBe(storyLink);

    // Edit story link toggle works before approval.
    await wrapper.find("button.winner-card__secondary").trigger("click");
    expect(wrapper.find("#winner-story-url").exists()).toBe(true);
    wrapper.unmount();
  });

  it("auto-polls for approval and unlocks the voucher once released", async () => {
    vi.spyOn(window, "matchMedia").mockReturnValue({
      matches: true,
    } as MediaQueryList);
    const wrapper = await signIn();
    await vi.waitFor(() =>
      expect(wrapper.find(".draw-stage").exists()).toBe(true),
    );
    await wrapper.find("button.draw-stage__button").trigger("click");

    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
    await wrapper
      .find("#winner-story-url")
      .setValue("https://www.instagram.com/stories/carol/999/");
    await wrapper.find("button.winner-page__posted").trigger("click");
    await vi.waitFor(() =>
      expect(wrapper.text()).toContain("Sent for approval"),
    );

    released = "KOMOOT-AUTO";
    await vi.advanceTimersByTimeAsync(10_000);
    vi.useRealTimers();
    await vi.waitFor(() =>
      expect(wrapper.find(".winner-page__code").text()).toBe("KOMOOT-AUTO"),
    );
    expect(lastBody?.poll).toBe(true);
    wrapper.unmount();
  });

  it("reveals instantly with reduced motion and shows a released voucher", async () => {
    released = "KOMOOT-123";
    vi.spyOn(window, "matchMedia").mockReturnValue({
      matches: true,
    } as MediaQueryList);
    const wrapper = await signIn();
    await vi.waitFor(() =>
      expect(wrapper.find(".draw-stage").exists()).toBe(true),
    );
    await wrapper.find("button.draw-stage__button").trigger("click");

    expect(wrapper.find(".winner-page__code").text()).toBe("KOMOOT-123");
    wrapper.unmount();
  });

  it.each([
    ["https://example.com/redeem?code=abc", true],
    ["javascript:alert(1)", false],
    ["Use https://example.com", false],
  ])(
    "turns only a bare https voucher into a button: %s",
    async (value, link) => {
      released = value;
      vi.spyOn(window, "matchMedia").mockReturnValue({
        matches: true,
      } as MediaQueryList);
      const wrapper = await signIn();
      await vi.waitFor(() =>
        expect(wrapper.find(".draw-stage").exists()).toBe(true),
      );
      await wrapper.find("button.draw-stage__button").trigger("click");

      const anchor = wrapper.find("a.winner-page__link");
      expect(anchor.exists()).toBe(link);
      if (link) {
        expect(anchor.attributes("href")).toBe(value);
        expect(anchor.attributes("rel")).toBe("noopener noreferrer");
        expect(wrapper.find(".winner-page__code").text()).toBe("abc");
      } else {
        expect(wrapper.find(".winner-page__code").text()).toBe(value);
      }
      wrapper.unmount();
    },
  );

  it("builds a story image and opens the share sheet", async () => {
    const context = {
      fillRect: vi.fn(),
      fillText: vi.fn(),
      measureText: (text: string) => ({ width: text.length * 60 }),
    };
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(
      context as unknown as CanvasRenderingContext2D,
    );
    vi.spyOn(HTMLCanvasElement.prototype, "toBlob").mockImplementation((done) =>
      done(new Blob(["png"])),
    );
    vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:story");
    const share = vi
      .fn()
      .mockResolvedValueOnce(undefined)
      .mockRejectedValueOnce(new Error("blocked"));
    vi.stubGlobal("navigator", { canShare: () => true, share });

    const wrapper = await mountSuspended(StoryShare, {
      props: { prizeName: "1 year of Komoot subscription for one rider" },
    });
    await vi.waitFor(() =>
      expect(wrapper.find(".story__share").exists()).toBe(true),
    );
    expect(wrapper.find(".story__save").attributes("download")).toBe(
      "bike-challenge-xmas-win.png",
    );

    await wrapper.find(".story__share").trigger("click");
    expect(share.mock.calls[0]![0].files).toHaveLength(1);
    await wrapper.find(".story__share").trigger("click");
    await vi.waitFor(() =>
      expect(wrapper.find(".story__error").exists()).toBe(true),
    );
    wrapper.unmount();
  });
});
