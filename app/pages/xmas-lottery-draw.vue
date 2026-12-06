<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from "vue";
import { useHead } from "#imports";
import DrawStage from "~/components/xmas-lottery/DrawStage.vue";
import StoryShare from "~/components/xmas-lottery/StoryShare.vue";

defineOptions({ name: "XmasLotteryDrawPage" });

interface WinnerArea {
  week: string;
  prizeName: string;
  posted: boolean;
  storyUrl: string | null;
  instagram: string | null;
  voucher: string | null;
  draw: { entries: string[]; winnerIndex: number; winnerName: string };
}

const POLL_INTERVAL_MS = 10_000;

const email = ref("");
const password = ref("");
const storyInput = ref("");
const editingStory = ref(false);
const area = ref<WinnerArea | null>(null);
const revealed = ref(false);
const isSubmitting = ref(false);
const errorMessage = ref("");
let pollTimer: ReturnType<typeof setInterval> | null = null;

// Only a bare https address becomes a button; codes and notes stay as text.
const voucherLink = computed(() =>
  /^https:\/\/\S+$/i.test(area.value?.voucher ?? "")
    ? area.value!.voucher!
    : "",
);

// Redeem links usually carry the code too, so show it for typing in by hand.
const linkCode = computed(() =>
  voucherLink.value
    ? new URLSearchParams(voucherLink.value.split("?")[1]).get("code")
    : null,
);

const submittedStoryLink = computed(() =>
  /^https:\/\/\S+$/i.test(area.value?.storyUrl ?? "")
    ? area.value!.storyUrl!
    : "",
);

async function request(posted: boolean, { poll = false } = {}) {
  if (!poll) errorMessage.value = "";
  if (!email.value.trim() || !password.value.trim()) {
    if (!poll) errorMessage.value = "Enter your email and password.";
    return;
  }
  if (!poll) isSubmitting.value = true;
  try {
    const nextArea = await $fetch<WinnerArea>("/api/xmas-lottery-winner", {
      method: "POST",
      body: {
        email: email.value.trim(),
        password: password.value.trim(),
        ...(poll ? { poll: true } : {}),
        ...(posted ? { posted, storyUrl: storyInput.value.trim() } : {}),
      },
    });
    area.value = nextArea;
    if (posted) {
      editingStory.value = false;
    }
    if (!storyInput.value && (nextArea.storyUrl || nextArea.instagram)) {
      storyInput.value =
        nextArea.storyUrl ||
        (nextArea.instagram ? `@${nextArea.instagram}` : "");
    }
  } catch (error) {
    if (poll) return;
    const statusCode = (error as { statusCode?: number }).statusCode;
    if (statusCode === 401) {
      errorMessage.value = "That email or password is not right.";
    } else if (statusCode === 400) {
      errorMessage.value =
        (error as { statusMessage?: string }).statusMessage ||
        "Enter a valid https:// Instagram story link or your @username.";
    } else {
      errorMessage.value = "Something went wrong. Please try again.";
    }
  } finally {
    if (!poll) isSubmitting.value = false;
  }
}

function stopPolling() {
  if (pollTimer !== null) {
    clearInterval(pollTimer);
    pollTimer = null;
  }
}

watch(
  () => Boolean(area.value?.posted && !area.value?.voucher),
  (waitingForApproval) => {
    stopPolling();
    if (!waitingForApproval || typeof window === "undefined") return;
    pollTimer = setInterval(() => {
      if (document.visibilityState === "hidden" || isSubmitting.value) return;
      void request(false, { poll: true });
    }, POLL_INTERVAL_MS);
  },
);

onBeforeUnmount(stopPolling);

useHead({
  title: "Xmas Lottery Winners | The Bike Challenge",
  meta: [{ name: "robots", content: "noindex, nofollow" }],
});
</script>

<template>
  <main class="winner-page">
    <SiteTopNav />

    <section class="winner-page__hero" aria-labelledby="winner-heading">
      <h1 id="winner-heading" class="winner-page__heading">Winners area</h1>

      <template v-if="area">
        <p class="winner-page__subtitle">
          Week {{ Number(area.week.slice(-2)) }} draw.
          {{ area.draw.entries.length }} riders in the draw.
        </p>
        <DrawStage
          :entries="area.draw.entries"
          :winner-index="area.draw.winnerIndex"
          @revealed="revealed = true"
        />
      </template>

      <template v-else>
        <p class="winner-page__subtitle">
          Sign in with the password we emailed you.
        </p>
        <form
          class="winner-card winner-page__login"
          novalidate
          @submit.prevent="request(false)"
        >
          <label class="winner-card__label" for="winner-email">
            Email address
          </label>
          <input
            id="winner-email"
            v-model="email"
            class="winner-card__input"
            type="email"
            autocomplete="email"
          />
          <label class="winner-card__label" for="winner-password">
            Password
          </label>
          <input
            id="winner-password"
            v-model="password"
            class="winner-card__input"
            type="text"
            autocomplete="off"
            autocapitalize="characters"
            spellcheck="false"
            placeholder="XXXX-XXXX-XXXX"
          />
          <p v-if="errorMessage" class="winner-card__error" role="alert">
            {{ errorMessage }}
          </p>
          <button
            type="submit"
            class="bc-btn bc-btn--amber-dark winner-card__button"
            :disabled="isSubmitting"
          >
            {{ isSubmitting ? "Checking..." : "Sign in" }}
          </button>
        </form>
      </template>
    </section>

    <section
      v-if="area && (revealed || area.posted)"
      class="winner-page__claim"
    >
      <div class="winner-card winner-page__voucher">
        <template v-if="area.voucher">
          <h2 class="winner-card__heading">Your voucher</h2>
          <a
            v-if="voucherLink"
            :href="voucherLink"
            target="_blank"
            rel="noopener noreferrer"
            class="bc-btn bc-btn--amber-dark winner-card__button winner-page__link"
          >
            Open your voucher
          </a>
          <p v-else class="winner-page__code">{{ area.voucher }}</p>
          <template v-if="linkCode">
            <p class="winner-card__text">Your code, if you are asked for it:</p>
            <p class="winner-page__code">{{ linkCode }}</p>
          </template>
          <p class="winner-card__text">{{ area.prizeName }}. Enjoy the ride!</p>
        </template>

        <template v-else-if="area.posted">
          <h2 class="winner-card__heading">Sent for approval</h2>
          <p class="winner-card__text">
            We received your story and notified the team. Keep this page open to
            unlock your voucher automatically once approved, or sign in again
            later with the same password.
          </p>
          <a
            v-if="submittedStoryLink"
            :href="submittedStoryLink"
            target="_blank"
            rel="noopener noreferrer"
            class="winner-page__submitted-link"
          >
            View submitted story
          </a>
          <p v-else-if="area.instagram" class="winner-card__text">
            Submitted handle: <strong>@{{ area.instagram }}</strong>
          </p>
          <button
            type="button"
            class="bc-btn bc-btn--amber-dark winner-card__button"
            :disabled="isSubmitting"
            @click="request(false)"
          >
            {{ isSubmitting ? "Checking..." : "Check status" }}
          </button>
          <button
            type="button"
            class="winner-card__secondary"
            @click="editingStory = !editingStory"
          >
            {{ editingStory ? "Cancel" : "Update story link" }}
          </button>
          <div v-if="editingStory" class="winner-card__edit">
            <label class="winner-card__label" for="winner-story-url">
              Link to your Instagram story
            </label>
            <input
              id="winner-story-url"
              v-model="storyInput"
              class="winner-card__input"
              type="url"
              autocapitalize="none"
              spellcheck="false"
              placeholder="https://www.instagram.com/stories/..."
            />
            <button
              type="button"
              class="bc-btn bc-btn--amber-dark winner-card__button winner-page__posted"
              :disabled="isSubmitting || !storyInput.trim()"
              @click="request(true)"
            >
              Update &amp; resend
            </button>
          </div>
        </template>

        <template v-else>
          <h2 class="winner-card__heading">Share your win</h2>
          <p class="winner-card__text">
            Post this image to your Instagram story and tag @bike.challenge,
            then paste your story link below. Once we approve it, your
            {{ area.prizeName }} voucher unlocks right here.
          </p>
          <StoryShare :prize-name="area.prizeName" />
          <label class="winner-card__label" for="winner-story-url">
            Link to your Instagram story
          </label>
          <input
            id="winner-story-url"
            v-model="storyInput"
            class="winner-card__input"
            type="url"
            autocapitalize="none"
            spellcheck="false"
            placeholder="https://www.instagram.com/stories/..."
          />
          <p class="winner-card__hint">
            In Instagram, open your story, tap Share, and choose Copy link. If
            you cannot copy the link, enter your @username.
          </p>
          <button
            type="button"
            class="bc-btn bc-btn--amber-dark winner-card__button winner-page__posted"
            :disabled="isSubmitting || !storyInput.trim()"
            @click="request(true)"
          >
            {{ isSubmitting ? "Sending..." : "Send story for approval" }}
          </button>
        </template>

        <p v-if="errorMessage" class="winner-card__error" role="alert">
          {{ errorMessage }}
        </p>
      </div>
    </section>
  </main>
</template>

<style lang="scss" scoped>
.winner-page {
  width: 100%;
  min-height: 100vh;
  background-color: $cream;

  &__hero {
    padding: 60px 20px 80px;
    background-color: $amber;
    text-align: center;
  }

  &__heading {
    color: $white;
    font-family: $font-primary;
    font-size: 40px;
    font-weight: 700;
    line-height: 48px;
    letter-spacing: -1.6px;
  }

  &__subtitle {
    margin: 16px 0 32px;
    color: $white;
    font-family: $font-primary;
    font-size: 18px;
    line-height: 27px;
  }

  &__claim {
    padding: 48px 20px 80px;
  }

  &__link {
    display: inline-flex;
    align-items: center;
    justify-content: center;
  }

  &__submitted-link {
    color: $amber;
    font-family: $font-ui;
    font-size: 15px;
    font-weight: 700;
    text-decoration: underline;
    overflow-wrap: anywhere;
  }

  &__code {
    color: $black;
    font-family: $font-primary;
    font-size: 24px;
    font-weight: 800;
    overflow-wrap: anywhere;
    user-select: all;
  }
}

.winner-card {
  max-width: 460px;
  margin: 0 auto;
  display: flex;
  flex-direction: column;
  gap: 14px;
  padding: 32px 24px;
  border-radius: 18px;
  background-color: $white;
  text-align: center;

  &__heading {
    color: $ink;
    font-family: $font-primary;
    font-size: 28px;
    font-weight: 800;
  }

  &__text,
  &__error,
  &__hint {
    color: $charcoal;
    font-family: $font-ui;
    font-size: 15px;
    line-height: 22px;
  }

  &__hint {
    font-size: 13px;
    line-height: 19px;
    text-align: left;
  }

  &__error {
    color: #b00020;
  }

  &__label {
    color: $ink;
    font-family: $font-ui;
    font-size: 14px;
    font-weight: 600;
    text-align: left;
  }

  &__input {
    width: 100%;
    min-height: 52px;
    padding: 12px 16px;
    border: 1px solid $muted;
    border-radius: 12px;
    font-family: $font-ui;
    font-size: 16px;
  }

  &__button {
    min-height: 54px;
    border: 0;

    &:disabled {
      opacity: 0.6;
    }
  }

  &__secondary {
    align-self: center;
    padding: 8px 12px;
    border: 0;
    background: transparent;
    color: $charcoal;
    font-family: $font-ui;
    font-size: 14px;
    font-weight: 600;
    text-decoration: underline;
    cursor: pointer;
  }

  &__edit {
    display: flex;
    flex-direction: column;
    gap: 12px;
    padding-top: 8px;
    border-top: 1px solid $cream;
  }
}
</style>
