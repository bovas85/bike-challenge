<script setup lang="ts">
import { computed, ref } from "vue";
import { useHead } from "#imports";
import DrawStage from "~/components/xmas-lottery/DrawStage.vue";
import StoryShare from "~/components/xmas-lottery/StoryShare.vue";

defineOptions({ name: "XmasLotteryDrawPage" });

interface WinnerArea {
  week: string;
  prizeName: string;
  posted: boolean;
  voucher: string | null;
  draw: { entries: string[]; winnerIndex: number; winnerName: string };
}

const email = ref("");
const password = ref("");
const instagram = ref("");
const area = ref<WinnerArea | null>(null);
const revealed = ref(false);
const isSubmitting = ref(false);
const errorMessage = ref("");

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

async function request(posted: boolean) {
  errorMessage.value = "";
  if (!email.value.trim() || !password.value.trim()) {
    errorMessage.value = "Enter your email and password.";
    return;
  }
  isSubmitting.value = true;
  try {
    area.value = await $fetch<WinnerArea>("/api/xmas-lottery-winner", {
      method: "POST",
      body: {
        email: email.value.trim(),
        password: password.value.trim(),
        ...(posted ? { posted, instagram: instagram.value.trim() } : {}),
      },
    });
  } catch (error) {
    errorMessage.value =
      (error as { statusCode?: number }).statusCode === 401
        ? "That email or password is not right."
        : "Something went wrong. Please try again.";
  } finally {
    isSubmitting.value = false;
  }
}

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
          <h2 class="winner-card__heading">Thanks for sharing</h2>
          <p class="winner-card__text">
            Once we have seen your story, your voucher will appear here. Sign in
            again with the same password to see it.
          </p>
          <button
            type="button"
            class="bc-btn bc-btn--amber-dark winner-card__button"
            :disabled="isSubmitting"
            @click="request(false)"
          >
            Check again
          </button>
        </template>

        <template v-else>
          <h2 class="winner-card__heading">Share your win</h2>
          <p class="winner-card__text">
            Post it to your Instagram story to receive {{ area.prizeName }}.
          </p>
          <StoryShare :prize-name="area.prizeName" />
          <label class="winner-card__label" for="winner-instagram">
            Your Instagram username
          </label>
          <input
            id="winner-instagram"
            v-model="instagram"
            class="winner-card__input"
            type="text"
            autocapitalize="none"
            spellcheck="false"
          />
          <button
            type="button"
            class="bc-btn bc-btn--amber-dark winner-card__button winner-page__posted"
            :disabled="isSubmitting || !instagram.trim()"
            @click="request(true)"
          >
            I've posted my story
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
  &__error {
    color: $charcoal;
    font-family: $font-ui;
    font-size: 15px;
    line-height: 22px;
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
}
</style>
