<script setup lang="ts">
/**
 * 诗词选择对话框：按标题搜索内置诗词，卡片分页展示（每次 20 条，可「更多」追加），
 * 选中后向上抛出 poem 事件。
 */
import { computed, onBeforeUnmount, ref, watch } from "vue";
import { hanziCount, loadPoems, searchPoems, type Poem } from "../lib/poetry";
import Button from "./ui/Button.vue";
import Input from "./ui/Input.vue";

const open = defineModel<boolean>({ default: false });
const emit = defineEmits<{ select: [poem: Poem] }>();

/** 每次追加的条数 */
const PAGE = 20;

const poems = ref<Poem[]>([]);
const loading = ref(false);
const loadError = ref("");
const query = ref("");
const shown = ref(PAGE);

const results = computed(() => searchPoems(poems.value, query.value));
const visible = computed(() => results.value.slice(0, shown.value));
const hasMore = computed(() => results.value.length > shown.value);
const remain = computed(() => Math.max(results.value.length - shown.value, 0));

/** 换关键字时重置分页 */
watch(query, () => {
  shown.value = PAGE;
});

watch(open, async (v) => {
  if (!v) return;
  if (poems.value.length === 0 && !loading.value) {
    loading.value = true;
    loadError.value = "";
    try {
      poems.value = await loadPoems();
    } catch (e) {
      loadError.value = `诗词数据加载失败：${String(e)}`;
    } finally {
      loading.value = false;
    }
  }
});

function close() {
  open.value = false;
}

function pick(p: Poem) {
  emit("select", p);
  close();
}

/** 首句摘要 */
function excerpt(p: Poem): string {
  return p.content.slice(0, 2).join("");
}

function onKeydown(e: KeyboardEvent) {
  if (e.key === "Escape") close();
}
watch(open, (v) => {
  if (v) window.addEventListener("keydown", onKeydown);
  else window.removeEventListener("keydown", onKeydown);
});
onBeforeUnmount(() => window.removeEventListener("keydown", onKeydown));
</script>

<template>
  <Teleport to="body">
    <div
      v-if="open"
      class="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4"
      @click.self="close"
    >
      <div
        class="flex max-h-[84vh] w-full max-w-3xl flex-col overflow-hidden rounded-xl border bg-background shadow-xl"
      >
        <!-- 头部 -->
        <div class="flex items-center justify-between gap-3 border-b px-5 py-3.5">
          <div class="flex items-baseline gap-2">
            <h2 class="text-sm font-semibold">选择诗词</h2>
            <span class="text-xs text-muted-foreground">诗经 · 楚辞 · 唐诗三百首 · 宋词三百首</span>
          </div>
          <button
            class="rounded-md p-1 text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
            title="关闭"
            @click="close"
          >
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round">
              <path d="M18 6 6 18M6 6l12 12" />
            </svg>
          </button>
        </div>

        <!-- 搜索 -->
        <div class="border-b px-5 py-3">
          <Input v-model="query" placeholder="按标题搜索，如：静夜思、关雎、水调歌头" />
        </div>

        <!-- 结果区 -->
        <div class="flex-1 overflow-y-auto px-5 py-4">
          <p v-if="loading" class="py-10 text-center text-sm text-muted-foreground">正在加载诗词数据…</p>
          <p v-else-if="loadError" class="py-10 text-center text-sm text-destructive">{{ loadError }}</p>
          <p v-else-if="results.length === 0" class="py-10 text-center text-sm text-muted-foreground">
            没有找到标题含「{{ query }}」的诗词
          </p>
          <div v-else class="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
            <button
              v-for="p in visible"
              :key="p.book + '/' + p.title + '/' + p.author"
              class="flex flex-col gap-1.5 rounded-lg border bg-card p-3 text-left transition-colors hover:border-primary/60 hover:bg-accent/60"
              @click="pick(p)"
            >
              <div class="flex items-start justify-between gap-2">
                <span class="text-sm font-medium leading-snug">{{ p.title }}</span>
                <span class="shrink-0 rounded bg-muted px-1.5 py-0.5 text-[11px] text-muted-foreground">
                  {{ hanziCount(p) }} 字
                </span>
              </div>
              <span class="text-xs text-muted-foreground">
                {{ [p.author, p.source, p.book].filter(Boolean).join(" · ") }}
              </span>
              <span class="line-clamp-2 text-xs leading-relaxed text-foreground/70">{{ excerpt(p) }}</span>
            </button>
          </div>
        </div>

        <!-- 底部 -->
        <div class="flex items-center justify-between gap-3 border-t px-5 py-3">
          <span class="text-xs text-muted-foreground">
            共 {{ results.length }} 条，已显示 {{ Math.min(shown, results.length) }} 条
          </span>
          <Button v-if="hasMore" variant="outline" size="sm" @click="shown += PAGE">
            更多（剩余 {{ remain }} 条）
          </Button>
          <span v-else-if="results.length" class="text-xs text-muted-foreground">已显示全部</span>
        </div>
      </div>
    </div>
  </Teleport>
</template>
