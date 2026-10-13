<script setup lang="ts">
withDefaults(defineProps<{ min?: number; max?: number; step?: number }>(), {
  min: 0,
  max: 100,
  step: 1,
});
const model = defineModel<number>({ default: 0 });
</script>

<template>
  <input
    v-model.number="model"
    type="range"
    :min="min"
    :max="max"
    :step="step"
    class="w-full h-1.5 appearance-none rounded-full bg-secondary accent-primary cursor-pointer [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:h-4 [&::-webkit-slider-thumb]:w-4 [&::-webkit-slider-thumb]:rounded-full [&::-webkit-slider-thumb]:bg-primary [&::-webkit-slider-thumb]:shadow"
  />
</template>
