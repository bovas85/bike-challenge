<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref } from "vue";

defineOptions({ name: "XmasLotteryStoryShare" });

const props = defineProps<{ prizeName: string }>();

const WIDTH = 1080;
const HEIGHT = 1920;
const FILE_NAME = "bike-challenge-xmas-win.png";

const imageUrl = ref("");
const canShareFile = ref(false);
const shareError = ref("");
let file: File | null = null;

function wrapText(
  context: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
) {
  const lines: string[] = [];
  let line = "";
  for (const word of text.split(/\s+/)) {
    const next = line ? `${line} ${word}` : word;
    if (line && context.measureText(next).width > maxWidth) {
      lines.push(line);
      line = word;
    } else {
      line = next;
    }
  }
  return [...lines, line];
}

// Drawn ahead of the tap: iOS only opens the share sheet straight from a click.
async function renderStory() {
  // A canvas does not trigger font downloads, so ask for it explicitly.
  await document.fonts?.load('800 68px "Noto Sans"').catch(() => []);
  const canvas = document.createElement("canvas");
  canvas.width = WIDTH;
  canvas.height = HEIGHT;
  const context = canvas.getContext("2d");
  if (!context) return;

  context.fillStyle = "#ea9922";
  context.fillRect(0, 0, WIDTH, HEIGHT);
  context.fillStyle = "#f7ede2";
  context.fillRect(70, 520, WIDTH - 140, 880);
  context.textAlign = "center";

  const write = (text: string, y: number, size: number, color: string) => {
    context.fillStyle = color;
    context.font = `800 ${size}px "Noto Sans", sans-serif`;
    const lines = wrapText(context, text, WIDTH - 240);
    lines.forEach((line, index) =>
      context.fillText(line, WIDTH / 2, y + index * size * 1.2),
    );
  };

  write("THE BIKE CHALLENGE", 330, 68, "#ffffff");
  write("I WON!", 790, 190, "#121212");
  write("Xmas Lottery", 920, 72, "#ea9922");
  write(props.prizeName, 1090, 68, "#121212");
  write("@bike.challenge", 1580, 64, "#ffffff");

  const blob = await new Promise<Blob | null>((resolve) =>
    canvas.toBlob(resolve, "image/png"),
  );
  if (!blob) return;
  file = new File([blob], FILE_NAME, { type: "image/png" });
  imageUrl.value = URL.createObjectURL(blob);
  canShareFile.value = Boolean(navigator.canShare?.({ files: [file] }));
}

async function share() {
  shareError.value = "";
  try {
    await navigator.share({ files: [file!] });
  } catch (error) {
    if ((error as Error).name !== "AbortError") {
      shareError.value = "Sharing did not work. Save the image instead.";
    }
  }
}

onMounted(renderStory);
onBeforeUnmount(() => URL.revokeObjectURL?.(imageUrl.value));
</script>

<template>
  <div class="story">
    <img
      v-if="imageUrl"
      :src="imageUrl"
      :alt="`Instagram story image: I won ${prizeName}`"
      class="story__preview"
    />
    <button
      v-if="canShareFile"
      type="button"
      class="bc-btn bc-btn--amber-dark story__button story__share"
      @click="share"
    >
      Share to Instagram
    </button>
    <a
      v-if="imageUrl"
      :href="imageUrl"
      :download="FILE_NAME"
      class="bc-btn bc-btn--amber-dark story__button story__save"
    >
      Save image
    </a>
    <p v-if="shareError" class="story__error" role="alert">{{ shareError }}</p>
    <p class="story__hint">
      Add the image to your Instagram story and tag @bike.challenge. If you
      cannot share it, press and hold the image and choose Save to Photos.
    </p>
  </div>
</template>

<style lang="scss" scoped>
.story {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 14px;

  &__preview {
    width: min(240px, 70%);
    border-radius: 14px;
  }

  &__button {
    width: 100%;
    min-height: 54px;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    border: 0;
  }

  &__hint,
  &__error {
    color: $charcoal;
    font-family: $font-ui;
    font-size: 15px;
    line-height: 22px;
  }

  &__error {
    color: #b00020;
  }
}
</style>
