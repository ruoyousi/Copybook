<script setup lang="ts">
const model = defineModel<boolean>({ default: false });
</script>

<template>
  <button
    type="button"
    role="switch"
    :aria-checked="model"
    class="inline-flex h-5 w-9 shrink-0 items-center rounded-full border-2 border-transparent shadow-sm transition-colors cursor-pointer"
    :class="model ? 'bg-primary' : 'bg-input'"
    @click="model = !model"
  >
    <span
      class="pointer-events-none block h-4 w-4 rounded-full bg-background shadow-lg ring-0 transition-transform"
      :class="model ? 'translate-x-4' : 'translate-x-0'"
    />
  </button>
</template>
