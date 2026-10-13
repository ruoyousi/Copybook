<script setup lang="ts">
defineProps<{ for?: string }>();
</script>

<template>
  <label
    :for="for"
    class="text-sm font-medium leading-none text-foreground/80 select-none"
  >
    <slot />
  </label>
</template>
