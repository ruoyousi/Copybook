<script setup lang="ts">
withDefaults(defineProps<{ placeholder?: string; rows?: number }>(), { rows: 4 });
const model = defineModel<string>({ default: "" });
</script>

<template>
  <textarea
    v-model="model"
    :rows="rows"
    :placeholder="placeholder"
    class="flex w-full rounded-md border border-input bg-transparent px-3 py-2 text-sm shadow-sm placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
  />
</template>
