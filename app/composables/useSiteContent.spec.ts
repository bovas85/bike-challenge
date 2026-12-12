import { afterEach, describe, expect, it, vi } from "vitest";
import { clearNuxtData, useRuntimeConfig } from "#app";
import fallbackContent from "~/data/site-content.json";
import {
  normalizeBlogAcf,
  normalizeEventAcf,
  normalizeGlobalAcf,
  normalizeHomeAcf,
  normalizeOffersAcf,
  normalizeXmasLotteryAcf,
  useBlogContent,
  useEventContent,
  useGlobalContent,
  useHomeContent,
  useOffersContent,
  useXmasLotteryContent,
} from "./useSiteContent";

describe("useSiteContent", () => {
  it("loads local fallback global content when WordPress API base is unset", async () => {
    const { data } = await useGlobalContent();
    expect(data.value.brandTitle).toBe(fallbackContent.global.brandTitle);
    expect(data.value.socialLinks).toHaveLength(4);
  });

  it("loads local fallback home content with hero, quote, video, and partners", async () => {
    const { data } = await useHomeContent();
    expect(data.value.hero.title).toBe("THE BIKE CHALLENGE");
    expect(data.value.videoSpotlight.youtubeId).toBe("bqWtHUoqeO0");
    expect(data.value.partnersSection.logos).toHaveLength(6);
  });

  it("loads local fallback offers content with all 16 partner discounts", async () => {
    const { data } = await useOffersContent();
    expect(data.value.subtitle).toBe("Gear we Trust");
    expect(data.value.offers).toHaveLength(17);
  });

  it("loads local fallback blog content with 6 Gravel Union articles", async () => {
    const { data } = await useBlogContent();
    expect(data.value.heading).toBe("Blog");
    expect(data.value.articles).toHaveLength(6);
  });

  it("loads local fallback event content for Culture Cycling Club Rideout", async () => {
    const { data } = await useEventContent();
    expect(data.value.title).toBe("Culture Cycling Club Rideout");
    expect(data.value.details).toHaveLength(5);
  });

  it("loads local fallback xmasLottery content and normalizes partial WP overrides", async () => {
    const { data } = await useXmasLotteryContent();
    expect(data.value.title).toBe(fallbackContent.xmasLottery.title);
    expect(data.value.prizes).toHaveLength(4);

    const normalized = normalizeXmasLotteryAcf([
      {
        id: 99,
        slug: "xmas-lottery",
        acf: {
          title: "WP Xmas Draw",
          modal: { title: "Enter Now", subtitle: "" },
          prizes: [
            {
              id: "week-1",
              title: "",
              description: "",
              image: { url: "", alt: "" },
            },
          ],
        },
      },
    ]);
    expect(normalized?.title).toBe("WP Xmas Draw");
    expect(normalized?.modal.title).toBe("Enter Now");
    expect(normalized?.modal.subtitle).toBe(
      fallbackContent.xmasLottery.modal.subtitle,
    );
    expect(normalized?.modal.communityOptions).toEqual(
      fallbackContent.xmasLottery.modal.communityOptions,
    );
    expect(normalized?.prizes).toHaveLength(1);
    expect(normalized?.prizes[0]?.title).toBe(
      fallbackContent.xmasLottery.prizes[0]!.title,
    );
    expect(normalized?.prizes[0]?.description).toBe(
      fallbackContent.xmasLottery.prizes[0]!.description,
    );
    expect(normalized?.prizes[0]?.image.url).toBe(
      fallbackContent.xmasLottery.prizes[0]!.image.url,
    );
    expect(normalized?.prizes[0]?.scribble).toBe(true);
  });

  it("treats empty WP options acf array as unset and preserves fallback social iconUrls", () => {
    expect(normalizeGlobalAcf({ acf: [] })).toBeUndefined();
    expect(normalizeGlobalAcf({ acf: {} })).toBeUndefined();
    const partial = normalizeGlobalAcf({
      acf: {
        brandTitle: "Custom Brand",
        socialLinks: [
          {
            name: "instagram",
            label: "Instagram",
            url: "https://instagram.com/bike.challenge",
            iconUrl: false,
          },
          {
            name: "strava",
            label: "Strava",
            url: "https://www.strava.com/clubs/859996",
            iconUrl: false,
          },
        ],
      },
    });
    expect(partial?.brandTitle).toBe("Custom Brand");
    expect(partial?.heroNavLinks).toEqual(fallbackContent.global.heroNavLinks);
    expect(partial?.socialLinks[0]?.iconUrl).toBeUndefined();
    expect(partial?.socialLinks[1]?.iconUrl).toBe(
      fallbackContent.global.socialLinks[0]!.iconUrl,
    );
  });

  it("falls back hero image and unwraps WP carouselImages objects cleanly", () => {
    const normalized = normalizeHomeAcf([
      {
        id: 32,
        slug: "home",
        acf: {
          hero: {
            desktop_bg: false,
            mobile_bg: false,
            title: "WP TITLE",
            subtitle: "",
            description: "",
          },
          joinJourney: { heading: "Live Heading", body: "Live Body" },
          viewFromBars: {
            carouselImages: [
              {
                image: {
                  url: "https://cdn.example.com/bar-1.jpg",
                  alt: "Bar 1",
                },
              },
            ],
          },
        },
      },
    ]);
    expect(normalized?.hero.title).toBe("WP TITLE");
    expect(normalized?.hero.subtitle).toBe(fallbackContent.home.hero.subtitle);
    expect(normalized?.hero.backgroundImage.url).toBe(
      fallbackContent.home.hero.backgroundImage.url,
    );
    expect(normalized?.joinJourney.heading).toBe("Live Heading");
    expect(normalized?.viewFromBars.carouselImages).toEqual([
      { url: "https://cdn.example.com/bar-1.jpg", alt: "Bar 1" },
    ]);
  });

  it("normalizes ACF repeater paragraph objects into plain strings", () => {
    const normalized = normalizeEventAcf([
      {
        id: 35,
        slug: "event",
        acf: {
          title: "Rideout",
          paragraphs: [{ text: "First paragraph." }, { text: "Second." }],
        },
      },
    ]);
    expect(normalized?.paragraphs).toEqual(["First paragraph.", "Second."]);
  });

  it("normalizes false overlayLogoUrl and missing WP offer/blog images cleanly", () => {
    const offers = normalizeOffersAcf([
      {
        id: 33,
        slug: "offers",
        acf: {
          offers: [
            {
              id: "asssavers",
              brand: "AssSavers",
              discountBadge: "15%",
              description: "Desc",
              code: "TBC15",
              codeUrl: "",
              url: "https://example.com",
              image: false,
              overlayLogoUrl: false,
            },
          ],
        },
      },
    ]);
    expect(offers?.offers[0]?.image.url).toBe(
      fallbackContent.offers.offers.find((item) => item.id === "asssavers")!
        .image.url,
    );
    expect(offers?.offers[0]?.overlayLogoUrl).toBeUndefined();
    expect(offers?.offers[0]?.codeUrl).toBeUndefined();

    const blog = normalizeBlogAcf([
      {
        id: 34,
        slug: "blog",
        acf: {
          articles: [
            {
              id: "isle-of-wight",
              title: "Island Hopping",
              excerpt: "Excerpt",
              image: { url: "https://cdn.example.com/iow.jpg", alt: "IOW" },
              url: "https://example.com",
              ctaLabel: "Read",
            },
          ],
        },
      },
    ]);
    expect(blog?.articles[0]?.image.url).toBe(
      "https://cdn.example.com/iow.jpg",
    );
  });

  it("keeps local fallback offers that are missing from the WP ACF repeater", () => {
    const wpIds = [
      "asssavers",
      "magicshine",
      "redshift",
      "pelotan",
      "carradice",
      "veloforte",
      "bikefinder",
      "loop",
      "velotool",
      "podium",
      "alterlock",
      "popcycling",
      "ogt",
      "bumbutter",
      "cycplus",
      "coospo",
    ];

    const offers = normalizeOffersAcf([
      {
        id: 33,
        slug: "offers",
        acf: {
          offers: wpIds.map((id) => ({
            id,
            brand: id,
            discountBadge: "15%",
            description: "Desc",
            code: "TBC15",
            url: "https://example.com",
            image: { url: `https://cdn.example.com/${id}.jpg`, alt: id },
          })),
        },
      },
    ]);

    const localOnlyIds = fallbackContent.offers.offers
      .map((item) => item.id)
      .filter((id) => !wpIds.includes(id));

    expect(localOnlyIds).toContain("woowind");
    expect(offers?.offers).toHaveLength(wpIds.length + localOnlyIds.length);
    expect(offers?.offers.find((item) => item.id === "woowind")?.brand).toBe(
      "Woowind Ventus Race Mini Bike Pump",
    );
    // WP entries keep their own image, not the local fallback's.
    expect(
      offers?.offers.find((item) => item.id === "asssavers")?.image.url,
    ).toBe("https://cdn.example.com/asssavers.jpg");
  });

  describe("client proxy routing (enableWpApiProxy)", () => {
    afterEach(() => {
      const runtimeConfig = useRuntimeConfig();
      runtimeConfig.public.wpApiBase = "";
      runtimeConfig.public.enableWpApiProxy = true;
      runtimeConfig.public.wpUseLocalFallback = true;
      clearNuxtData();
      vi.unstubAllGlobals();
      vi.restoreAllMocks();
    });

    it("routes client-side fetches through /api/wp when enableWpApiProxy is enabled", async () => {
      const runtimeConfig = useRuntimeConfig();
      runtimeConfig.public.wpApiBase =
        "https://bike.moustachedesign.fyi/wp-json";
      runtimeConfig.public.enableWpApiProxy = true;
      clearNuxtData("siteGlobal");

      const fetchMock = vi.fn().mockResolvedValueOnce({
        acf: { brandTitle: "Live WP Brand" },
      });
      vi.stubGlobal("$fetch", fetchMock);

      const { data } = await useGlobalContent();

      expect(fetchMock).toHaveBeenCalledTimes(1);
      expect(fetchMock.mock.calls[0]![0]).toBe(
        "/api/wp/acf/v3/options/options?_fields=acf",
      );
      expect(data.value.brandTitle).toBe("Live WP Brand");
    });

    it("fetches wpApiBase directly when enableWpApiProxy is disabled", async () => {
      const runtimeConfig = useRuntimeConfig();
      runtimeConfig.public.wpApiBase =
        "https://bike.moustachedesign.fyi/wp-json";
      runtimeConfig.public.enableWpApiProxy = false;
      clearNuxtData("offersPage");

      const fetchMock = vi.fn().mockResolvedValueOnce([
        {
          id: 33,
          slug: "offers",
          acf: { brandHeader: "Direct Offers Header" },
        },
      ]);
      vi.stubGlobal("$fetch", fetchMock);

      const { data } = await useOffersContent();

      expect(fetchMock).toHaveBeenCalledTimes(1);
      expect(fetchMock.mock.calls[0]![0]).toBe(
        "https://bike.moustachedesign.fyi/wp-json/wp/v2/pages?slug=offers&_fields=id,slug,title,acf&acf_format=standard",
      );
      expect(data.value.brandHeader).toBe("Direct Offers Header");
    });

    it("falls back to local bundle on proxy error when wpUseLocalFallback is true", async () => {
      const runtimeConfig = useRuntimeConfig();
      runtimeConfig.public.wpApiBase =
        "https://bike.moustachedesign.fyi/wp-json";
      runtimeConfig.public.enableWpApiProxy = true;
      runtimeConfig.public.wpUseLocalFallback = true;
      clearNuxtData("blogPage");

      vi.stubGlobal(
        "$fetch",
        vi.fn().mockRejectedValueOnce(new Error("502 Bad Gateway")),
      );

      const { data } = await useBlogContent();
      expect(data.value.heading).toBe(fallbackContent.blog.heading);
    });
  });
});
