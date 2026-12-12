import { afterEach, describe, expect, it, vi } from "vitest";
import { mountSuspended, registerEndpoint } from "@nuxt/test-utils/runtime";
import { injectHead } from "#imports";
import { resolveTags } from "unhead/utils";
import { flushPromises } from "@vue/test-utils";
import { createError, readBody } from "h3";
import fallbackContent from "~/data/site-content.json";
import XmasLotteryPage from "./xmas-lottery.vue";

const lotteryContent = fallbackContent.xmasLottery;

describe("XmasLotteryPage (/xmas-lottery)", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    document.body.style.overflow = "";
  });

  it("renders private page content without exposing /xmas-lottery in navigation menus", async () => {
    const wrapper = await mountSuspended(XmasLotteryPage, {
      route: "/xmas-lottery",
    });

    const nav = wrapper.find("nav.site-top-nav");
    expect(nav.exists()).toBe(true);
    expect(nav.html()).not.toContain("xmas-lottery");

    expect(
      fallbackContent.global.heroNavLinks.some(
        (item) => item.to === "/xmas-lottery",
      ),
    ).toBe(false);

    const head = injectHead();
    const headTags = head ? resolveTags(head) : [];
    const robotsTag = headTags.find(
      (tag) => tag.tag === "meta" && tag.props?.name === "robots",
    );
    expect(robotsTag?.props?.content).toBe("noindex, nofollow");
    expect(wrapper.find("p.xmas-hero__brand").text()).toBe(
      lotteryContent.brandHeader,
    );
    expect(wrapper.find("h1.xmas-feed__heading").text()).toBe(
      lotteryContent.title,
    );
    expect(wrapper.find("p.xmas-feed__subtitle").text()).toBe(
      lotteryContent.subtitle,
    );
    expect(wrapper.find("button.xmas-feed__join-btn").text()).toBe(
      lotteryContent.joinButtonLabel,
    );
    const prizeCards = wrapper.findAll("article.xmas-prize-card");
    expect(prizeCards).toHaveLength(lotteryContent.prizes.length);
    // Open prizes render first, won ones sink to the bottom of the grid.
    const orderedPrizes = [...lotteryContent.prizes].sort(
      (a, b) => Number(Boolean(a.won)) - Number(Boolean(b.won)),
    );
    for (const [idx, card] of prizeCards.entries()) {
      const prize = orderedPrizes[idx]!;
      expect(card.find("img.xmas-prize-card__image").attributes("src")).toBe(
        prize.image.url,
      );
      const title = card.find("h2.xmas-prize-card__title");
      expect(title.text()).toContain(prize.title);
      if (prize.won) {
        expect(title.find(".xmas-prize-card__won-badge").exists()).toBe(true);
        expect(card.classes()).toContain("xmas-prize-card--won");
      } else {
        expect(title.find(".xmas-prize-card__won-badge").exists()).toBe(false);
        expect(card.classes()).not.toContain("xmas-prize-card--won");
      }
      expect(card.find("button").exists()).toBe(false);
    }
    expect(wrapper.findAll("article.xmas-step-card")).toHaveLength(
      lotteryContent.steps.length,
    );
    expect(wrapper.find("section.partners").exists()).toBe(true);
    expect(wrapper.find(".xmas-modal-backdrop").exists()).toBe(false);
  });

  it("opens the email capture modal on Join click and closes via Escape or close button", async () => {
    const wrapper = await mountSuspended(XmasLotteryPage, {
      route: "/xmas-lottery",
    });

    await wrapper.find("button.xmas-feed__join-btn").trigger("click");
    await flushPromises();

    const dialog = wrapper.find('[role="dialog"]');
    expect(dialog.exists()).toBe(true);
    expect(dialog.text()).toContain(lotteryContent.modal.title);

    window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
    await flushPromises();
    expect(wrapper.find('[role="dialog"]').exists()).toBe(false);

    await wrapper.find("button.xmas-how__join-btn").trigger("click");
    await flushPromises();
    expect(wrapper.find('[role="dialog"]').exists()).toBe(true);

    await wrapper.find("button.xmas-modal__close").trigger("click");
    await flushPromises();
    expect(wrapper.find('[role="dialog"]').exists()).toBe(false);
  });

  it("validates name, email, and community client-side and submits valid entry to /api/xmas-lottery", async () => {
    let receivedBody: unknown = null;
    registerEndpoint("/api/xmas-lottery", {
      method: "POST",
      handler: async (event) => {
        receivedBody = await readBody(event);
        return {
          ok: true,
          message: "You're in the Xmas Lottery!",
          entry: receivedBody,
        };
      },
    });

    const wrapper = await mountSuspended(XmasLotteryPage, {
      route: "/xmas-lottery",
    });

    await wrapper.find("button.xmas-feed__join-btn").trigger("click");
    await flushPromises();

    // Missing name
    await wrapper.find("form.xmas-modal__form").trigger("submit.prevent");
    await flushPromises();
    expect(receivedBody).toBeNull();
    expect(wrapper.find(".xmas-modal__banner--error").text()).toBe(
      "Please enter your name.",
    );

    // Invalid email
    await wrapper.find("#xmas-lottery-name").setValue("  Alex Rider  ");
    await wrapper.find("#xmas-lottery-email").setValue("bad-email");
    await wrapper.find("form.xmas-modal__form").trigger("submit.prevent");
    await flushPromises();

    expect(receivedBody).toBeNull();
    expect(wrapper.find(".xmas-modal__banner--error").text()).toBe(
      "Please enter a valid email address.",
    );

    // Missing community selection
    await wrapper
      .find("#xmas-lottery-email")
      .setValue("  Rider@BikeClub.CO.UK  ");
    await wrapper.find("form.xmas-modal__form").trigger("submit.prevent");
    await flushPromises();
    expect(receivedBody).toBeNull();
    expect(wrapper.find(".xmas-modal__banner--error").text()).toBe(
      "Please select where you are joining from.",
    );

    // Verify dropdown options and submit valid entry
    const communityOptions = wrapper
      .findAll("#xmas-lottery-community option:not([disabled])")
      .map((opt) => opt.text());
    expect(communityOptions).toEqual([
      "Bike Challenge Community",
      "Cycling Culture Club",
    ]);

    await wrapper
      .find("#xmas-lottery-community")
      .setValue("Cycling Culture Club");
    await wrapper.find("form.xmas-modal__form").trigger("submit.prevent");
    await flushPromises();
    await flushPromises();

    expect(receivedBody).toEqual({
      name: "Alex Rider",
      email: "rider@bikeclub.co.uk",
      community: "Cycling Culture Club",
    });
    expect(wrapper.find(".xmas-modal__success").exists()).toBe(true);
    expect(wrapper.find(".xmas-modal__success").text()).toContain(
      lotteryContent.modal.successTitle,
    );

    await wrapper.find("button.xmas-modal__done").trigger("click");
    await flushPromises();
    expect(wrapper.find('[role="dialog"]').exists()).toBe(false);
  });

  it("shows friendly duplicate banner when /api/xmas-lottery returns 409", async () => {
    registerEndpoint("/api/xmas-lottery", {
      method: "POST",
      handler: () => {
        throw createError({
          statusCode: 409,
          statusMessage: "This email is already entered in the Xmas Lottery.",
        });
      },
    });

    const wrapper = await mountSuspended(XmasLotteryPage, {
      route: "/xmas-lottery",
    });

    await wrapper.find("button.xmas-feed__join-btn").trigger("click");
    await flushPromises();

    await wrapper.find("#xmas-lottery-name").setValue("Repeat Rider");
    await wrapper.find("#xmas-lottery-email").setValue("repeat@example.com");
    await wrapper
      .find("#xmas-lottery-community")
      .setValue("Bike Challenge Community");
    await wrapper.find("form.xmas-modal__form").trigger("submit.prevent");
    await flushPromises();
    await flushPromises();

    const banner = wrapper.find(".xmas-modal__banner--info");
    expect(banner.exists()).toBe(true);
    expect(banner.text()).toBe(lotteryContent.modal.alreadyEnteredMessage);
  });

  it("shows error banner when /api/xmas-lottery fails with a non-409 error", async () => {
    registerEndpoint("/api/xmas-lottery", {
      method: "POST",
      handler: () => {
        throw createError({
          statusCode: 500,
          statusMessage: "Storage temporarily unavailable",
        });
      },
    });

    const wrapper = await mountSuspended(XmasLotteryPage, {
      route: "/xmas-lottery",
    });

    await wrapper.find("button.xmas-feed__join-btn").trigger("click");
    await flushPromises();

    await wrapper.find("#xmas-lottery-name").setValue("Test Rider");
    await wrapper.find("#xmas-lottery-email").setValue("rider@example.com");
    await wrapper
      .find("#xmas-lottery-community")
      .setValue("Bike Challenge Community");
    await wrapper.find("form.xmas-modal__form").trigger("submit.prevent");
    await flushPromises();
    await flushPromises();

    const banner = wrapper.find(".xmas-modal__banner--error");
    expect(banner.exists()).toBe(true);
    expect(banner.text()).toBe("Storage temporarily unavailable");
  });
});
