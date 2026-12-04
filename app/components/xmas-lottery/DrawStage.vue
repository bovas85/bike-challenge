<script setup lang="ts">
import { computed, onBeforeUnmount, ref } from "vue";

defineOptions({ name: "XmasLotteryDrawStage" });

const props = defineProps<{ entries: string[]; winnerIndex: number }>();
const emit = defineEmits<{ revealed: [] }>();

const SPIN_STEPS = 28;

const phase = ref<"idle" | "spinning" | "done">("idle");
const activeIndex = ref<number | null>(null);
let timer: ReturnType<typeof setTimeout> | undefined;

const spotlight = computed(() =>
  activeIndex.value === null ? "? ? ?" : props.entries[activeIndex.value],
);

const buttonLabel = computed(() => {
  if (phase.value === "spinning") return "Drawing...";
  return phase.value === "done" ? "Replay the draw" : "Start the draw";
});

function wait(ms: number) {
  return new Promise<void>((resolve) => {
    timer = setTimeout(resolve, ms);
  });
}

async function play() {
  if (phase.value === "spinning") return;
  phase.value = "spinning";
  activeIndex.value = null;

  const reduceMotion = window.matchMedia?.(
    "(prefers-reduced-motion: reduce)",
  ).matches;

  if (!reduceMotion && props.entries.length > 1) {
    for (let step = 1; step < SPIN_STEPS; step += 1) {
      const others = props.entries
        .map((_, index) => index)
        .filter((index) => index !== activeIndex.value);
      activeIndex.value = others[Math.floor(Math.random() * others.length)]!;
      // Starts fast and slows down towards the reveal.
      await wait(60 + 360 * (step / SPIN_STEPS) ** 3);
    }
  }
  activeIndex.value = props.winnerIndex;
  phase.value = "done";
  emit("revealed");
}

onBeforeUnmount(() => clearTimeout(timer));
</script>

<template>
  <div class="draw-stage" :class="`draw-stage--${phase}`">
    <p class="draw-stage__spotlight" aria-hidden="true">{{ spotlight }}</p>

    <ul class="draw-stage__pool" aria-label="Entries in this draw">
      <li
        v-for="(name, index) in entries"
        :key="index"
        class="draw-stage__chip"
        :class="{
          'draw-stage__chip--active':
            phase === 'spinning' && activeIndex === index,
          'draw-stage__chip--winner': phase === 'done' && index === winnerIndex,
        }"
      >
        {{ name }}
      </li>
    </ul>

    <button
      type="button"
      class="bc-btn bc-btn--white draw-stage__button"
      :disabled="phase === 'spinning'"
      @click="play"
    >
      {{ buttonLabel }}
    </button>

    <p class="draw-stage__result" aria-live="polite">
      {{ phase === "done" ? `${entries[winnerIndex]} wins!` : "" }}
    </p>

    <div
      v-if="phase === 'done'"
      class="draw-stage__confetti"
      aria-hidden="true"
    >
      <span
        v-for="n in 36"
        :key="n"
        :style="{
          left: `${(n * 37) % 100}%`,
          animationDelay: `${(n % 9) * 0.12}s`,
        }"
      />
    </div>
  </div>
</template>

<style lang="scss" scoped>
.draw-stage {
  position: relative;
  max-width: 720px;
  margin: 0 auto;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 28px;
  text-align: center;

  &__spotlight {
    width: 100%;
    padding: 32px 16px;
    border-radius: 18px;
    background-color: $white;
    color: $black;
    font-family: $font-primary;
    font-size: 36px;
    font-weight: 800;
    line-height: 44px;

    @include tablet-up {
      font-size: 56px;
      line-height: 64px;
    }
  }

  &--done &__spotlight {
    animation: draw-pop 0.5s ease-out;
  }

  &__pool {
    width: 100%;
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(120px, 1fr));
    gap: 10px;
    padding: 0;
    list-style: none;
  }

  &__chip {
    padding: 12px 8px;
    border: 2px solid rgb(255 255 255 / 50%);
    border-radius: 12px;
    color: $white;
    font-family: $font-primary;
    font-size: 16px;
    font-weight: 700;
    transition:
      transform 0.08s,
      background-color 0.08s;

    &--active {
      transform: scale(1.08);
      background-color: $white;
      color: $black;
    }

    &--winner {
      transform: scale(1.06);
      border-color: $black;
      background-color: $black;
      color: $white;
    }
  }

  &__button {
    min-width: 200px;
    min-height: 56px;
    border: 0;
    border-radius: 12px;
    background-color: $white;
    color: $black;
    font-family: $font-primary;
    font-size: 16px;
    font-weight: 700;

    &:disabled {
      cursor: default;
      opacity: 0.7;
    }

    &:focus-visible {
      outline: 2px solid $black;
      outline-offset: 3px;
    }
  }

  &__result {
    min-height: 34px;
    color: $white;
    font-family: $font-primary;
    font-size: 28px;
    font-weight: 800;
  }

  &__confetti {
    position: absolute;
    inset: 0;
    overflow: hidden;
    pointer-events: none;

    span {
      position: absolute;
      top: -16px;
      width: 8px;
      height: 14px;
      background-color: $white;
      opacity: 0;
      animation: draw-fall 2.4s ease-in forwards;

      &:nth-child(3n) {
        background-color: $black;
      }

      &:nth-child(3n + 1) {
        background-color: $cream;
      }
    }
  }

  @media (prefers-reduced-motion: reduce) {
    &__spotlight {
      animation: none;
    }

    &__confetti {
      display: none;
    }
  }
}

@keyframes draw-pop {
  0% {
    transform: scale(0.9);
  }

  60% {
    transform: scale(1.04);
  }

  100% {
    transform: scale(1);
  }
}

@keyframes draw-fall {
  0% {
    transform: translateY(0) rotate(0);
    opacity: 1;
  }

  100% {
    transform: translateY(640px) rotate(540deg);
    opacity: 0;
  }
}
</style>
