<script setup lang="ts">
import { computed } from "vue";
import {
  PIECE_ROTATIONS,
  type FallingBlocksPiece
} from "../../rulesets/falling-blocks-v2";
import type { MeshworkResourceTheme } from "../../renderer/pixi";

const props = defineProps<{
  piece: FallingBlocksPiece;
  theme: MeshworkResourceTheme;
  label: string;
}>();
const pieceNames: Readonly<Record<FallingBlocksPiece, string>> = {
  bar: "I",
  square: "O",
  tee: "T",
  "skew-left": "S",
  "skew-right": "Z",
  "hook-left": "J",
  "hook-right": "L"
};
const accessibleName = computed(
  () => `${props.label}: ${pieceNames[props.piece]} piece`
);
</script>

<template>
  <svg
    width="80"
    height="48"
    viewBox="0 0 4 2.4"
    role="img"
    :aria-label="accessibleName"
  >
    <title>{{ accessibleName }}</title>
    <rect
      v-for="cell in PIECE_ROTATIONS[piece][0]"
      :key="`${cell.x}:${cell.y}`"
      :x="cell.x + 0.06"
      :y="cell.y + 0.06"
      width="0.88"
      height="0.88"
      rx="0.08"
      :fill="theme.palettes.fallingBlocks.pieces[piece]"
      :stroke="theme.palettes.fallingBlocks.grid"
      stroke-width="0.05"
    />
  </svg>
</template>
