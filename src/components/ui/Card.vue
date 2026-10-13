<script setup lang="ts">
defineProps<{ title?: string; desc?: string }>();
</script>

<template>
  <div class="rounded-lg border bg-card text-card-foreground shadow-sm">
    <div v-if="title" class="flex flex-col space-y-1 p-4 pb-2">
      <h3 class="font-semibold leading-none tracking-tight text-sm">{{ title }}</h3>
      <p v-if="desc" class="text-xs text-muted-foreground">{{ desc }}</p>
    </div>
    <div class="p-4 pt-2">
      <slot />
    </div>
  </div>
</template>
