<script setup lang="ts">
defineProps<{ options: { value: string; label: string }[] }>();
const model = defineModel<string>({ default: "" });
</script>

<template>
  <div class="inline-flex rounded-md bg-muted p-0.5" role="tablist">
    <button
      v-for="opt in options"
      :key="opt.value"
      type="button"
      role="tab"
      class="rounded-sm px-3 py-1 text-sm font-medium transition-all cursor-pointer"
      :class="
        model === opt.value
          ? 'bg-background text-foreground shadow-sm'
          : 'text-muted-foreground hover:text-foreground'
      "
      @click="model = opt.value"
    >
      {{ opt.label }}
    </button>
  </div>
</template>
