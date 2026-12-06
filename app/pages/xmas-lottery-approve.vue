<script setup lang="ts">
import { computed, onMounted, ref } from "vue";
import { useHead, useRoute } from "#imports";

defineOptions({ name: "XmasLotteryApprovePage" });

interface ApprovalDetails {
  week: string;
  winnerEmail: string;
  prizeName: string;
  storyUrl: string | null;
  instagram: string | null;
  postedAt: string;
  queuedPrize: string | null;
  releasedPrize: string | null;
}

const route = useRoute();
const week = computed(() =>
  typeof route.query.week === "string" ? route.query.week.trim() : "",
);
const token = computed(() =>
  typeof route.query.token === "string" ? route.query.token.trim() : "",
);

const loading = ref(true);
const loadError = ref("");
const details = ref<ApprovalDetails | null>(null);
const prizeInput = ref("");
const submitting = ref(false);
const submitError = ref("");
const approvedMessage = ref("");

const safeStoryUrl = computed(() =>
  /^https:\/\/\S+$/i.test(details.value?.storyUrl ?? "")
    ? details.value!.storyUrl!
    : "",
);

onMounted(async () => {
  if (!week.value || !token.value) {
    loading.value = false;
    loadError.value = "Open the approval link from your notification email.";
    return;
  }
  try {
    const data = await $fetch<ApprovalDetails>("/api/xmas-lottery-approve", {
      query: { week: week.value, token: token.value },
    });
    details.value = data;
    prizeInput.value = data.releasedPrize ?? data.queuedPrize ?? "";
  } catch (error) {
    const statusCode = (error as { statusCode?: number }).statusCode;
    loadError.value =
      statusCode === 401
        ? "This approval link is invalid or expired."
        : "Could not load this story claim. Please try again.";
  } finally {
    loading.value = false;
  }
});

async function approve() {
  submitError.value = "";
  approvedMessage.value = "";
  if (!prizeInput.value.trim()) {
    submitError.value = "Enter the voucher link or code to release.";
    return;
  }
  submitting.value = true;
  try {
    const res = await $fetch<{
      ok: boolean;
      week: string;
      winnerEmail: string;
      prize: string;
    }>("/api/xmas-lottery-approve", {
      method: "POST",
      body: {
        week: week.value,
        token: token.value,
        prize: prizeInput.value.trim(),
      },
    });
    if (details.value) {
      details.value = { ...details.value, releasedPrize: res.prize };
    }
    approvedMessage.value = `Approved! ${res.winnerEmail} can now see their voucher on /xmas-lottery-draw.`;
  } catch (error) {
    const statusCode = (error as { statusCode?: number }).statusCode;
    submitError.value =
      statusCode === 400
        ? "Enter the voucher link or code to release."
        : "Could not approve right now. Please try again.";
  } finally {
    submitting.value = false;
  }
}

useHead({
  title: "Approve Xmas Lottery Story | The Bike Challenge",
  meta: [{ name: "robots", content: "noindex, nofollow" }],
});
</script>

<template>
  <main class="approve-page">
    <SiteTopNav />

    <section class="approve-page__hero" aria-labelledby="approve-heading">
      <h1 id="approve-heading" class="approve-page__heading">Story approval</h1>
      <p class="approve-page__subtitle">
        Review the winner's Instagram story and release their voucher code.
      </p>
    </section>

    <section class="approve-page__body">
      <div class="approve-card">
        <p v-if="loading" class="approve-card__text">
          Checking approval link...
        </p>

        <p v-else-if="loadError" class="approve-card__error" role="alert">
          {{ loadError }}
        </p>

        <template v-else-if="details">
          <h2 class="approve-card__heading">{{ details.prizeName }}</h2>
          <p class="approve-card__meta">
            <strong>Winner:</strong> {{ details.winnerEmail }}<br />
            <strong>Draw:</strong> {{ details.week }}
          </p>

          <a
            v-if="safeStoryUrl"
            :href="safeStoryUrl"
            target="_blank"
            rel="noopener noreferrer"
            class="bc-btn bc-btn--amber-dark approve-card__button approve-card__story-link"
          >
            Open Instagram story
          </a>
          <p v-if="details.instagram" class="approve-card__text">
            Instagram: <strong>@{{ details.instagram }}</strong>
          </p>

          <form class="approve-card__form" novalidate @submit.prevent="approve">
            <label class="approve-card__label" for="approve-prize">
              Voucher link or code
            </label>
            <input
              id="approve-prize"
              v-model="prizeInput"
              class="approve-card__input"
              type="text"
              autocomplete="off"
              spellcheck="false"
              placeholder="https://www.komoot.com/... or CODE"
            />
            <p v-if="submitError" class="approve-card__error" role="alert">
              {{ submitError }}
            </p>
            <p
              v-if="approvedMessage"
              class="approve-card__success"
              role="status"
            >
              {{ approvedMessage }}
            </p>
            <button
              type="submit"
              class="bc-btn bc-btn--amber-dark approve-card__button approve-card__submit"
              :disabled="submitting"
            >
              {{
                submitting
                  ? "Releasing..."
                  : details.releasedPrize
                    ? "Update released voucher"
                    : "Approve & release code"
              }}
            </button>
          </form>
        </template>
      </div>
    </section>
  </main>
</template>

<style lang="scss" scoped>
.approve-page {
  width: 100%;
  min-height: 100vh;
  background-color: $cream;

  &__hero {
    padding: 60px 20px 64px;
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
    margin-top: 14px;
    color: $white;
    font-family: $font-primary;
    font-size: 18px;
    line-height: 27px;
  }

  &__body {
    padding: 40px 20px 80px;
  }
}

.approve-card {
  max-width: 480px;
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
    font-size: 26px;
    font-weight: 800;
  }

  &__meta,
  &__text,
  &__error,
  &__success {
    color: $charcoal;
    font-family: $font-ui;
    font-size: 15px;
    line-height: 22px;
    overflow-wrap: anywhere;
  }

  &__error {
    color: #b00020;
  }

  &__success {
    padding: 12px 14px;
    border-radius: 10px;
    background-color: $cream;
    color: $ink;
    font-weight: 600;
  }

  &__form {
    display: flex;
    flex-direction: column;
    gap: 12px;
    margin-top: 6px;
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
    display: inline-flex;
    align-items: center;
    justify-content: center;
    border: 0;

    &:disabled {
      opacity: 0.6;
    }
  }
}
</style>
