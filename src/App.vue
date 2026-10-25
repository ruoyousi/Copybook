<script setup lang="ts">
import { computed, onMounted, ref, watch } from "vue";
import { buildLayout, type Layout } from "./lib/layout";
import { renderPageSvg } from "./lib/render";
import { buildPdfPayload } from "./lib/export";
import { extractChars, DEFAULT_CONFIG, FONTS, type Config, type GridType } from "./lib/types";
import { getStrokeData } from "./lib/strokes";
import { isTauri, invoke } from "./lib/tauri";
import Button from "./components/ui/Button.vue";
import Textarea from "./components/ui/Textarea.vue";
import Label from "./components/ui/Label.vue";
import Slider from "./components/ui/Slider.vue";
import Switch from "./components/ui/Switch.vue";
import Input from "./components/ui/Input.vue";
import Tabs from "./components/ui/Tabs.vue";
import PoetryPicker from "./components/PoetryPicker.vue";
import type { Poem } from "./lib/poetry";

const STORAGE_KEY = "copybook-config-v1";

const cfg = ref<Config>(loadConfig());
const layout = ref<Layout | null>(null);
const svgs = ref<string[]>([]);
const building = ref(false);
const message = ref("");
const missingStrokes = ref<string[]>([]);
/** 诗词选择对话框 */
const pickerOpen = ref(false);

function loadConfig(): Config {
  const cfg: Config = { ...DEFAULT_CONFIG };
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const saved = JSON.parse(raw);
      Object.assign(cfg, saved, {
        strokePages: { ...DEFAULT_CONFIG.strokePages, ...(saved.strokePages ?? {}) },
      });
    }
  } catch {
    /* ignore */
  }
  // URL 参数覆盖（便于分享/调试）：?mode=strokes&chars=春天&grid=mi
  try {
    const params = new URLSearchParams(location.search);
    const mode = params.get("mode");
    if (mode === "strokes" || mode === "chars") cfg.mode = mode;
    const chars = params.get("chars");
    if (chars) cfg.input = chars;
    const grid = params.get("grid");
    if (grid && ["tian", "mi", "fang", "kong"].includes(grid)) cfg.gridType = grid as GridType;
  } catch {
    /* ignore */
  }
  return cfg;
}

function saveConfig() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(cfg.value));
  } catch {
    /* ignore */
  }
}

let buildSeq = 0;
async function rebuild() {
  const seq = ++buildSeq;
  building.value = true;
  try {
    const lay = await buildLayout(cfg.value);
    if (seq !== buildSeq) return;
    layout.value = lay;
    svgs.value = lay.pages.map((p) => renderPageSvg(p, cfg.value, lay));
    // 笔顺模式下检查缺数据的字
    missingStrokes.value = [];
    if (cfg.value.mode === "strokes") {
      const chars = extractChars(cfg.value.input, 50);
      const missing: string[] = [];
      for (const ch of chars) {
        if (!(await getStrokeData(ch))) missing.push(ch);
      }
      missingStrokes.value = missing;
    }
  } finally {
    if (seq === buildSeq) building.value = false;
  }
}

let timer: ReturnType<typeof setTimeout> | undefined;
watch(
  cfg,
  () => {
    saveConfig();
    clearTimeout(timer);
    timer = setTimeout(rebuild, 150);
  },
  { deep: true },
);

onMounted(rebuild);

const charCount = computed(() => extractChars(cfg.value.input, 50).length);

/* ---------- 格子类型选择器 ---------- */
const gridTypes: { value: GridType; label: string }[] = [
  { value: "tian", label: "田字格" },
  { value: "mi", label: "米字格" },
  { value: "fang", label: "方格" },
  { value: "kong", label: "空白格" },
];

function gridIcon(type: GridType): string {
  const s = (inner: string) =>
    `<svg viewBox="0 0 24 24" width="30" height="30"><rect x="2" y="2" width="20" height="20" fill="none" stroke="#e05a5a" stroke-width="1.4"/>${inner}</svg>`;
  const dash = 'stroke-dasharray="2.5 2"';
  switch (type) {
    case "tian":
      return s(
        `<line x1="12" y1="2" x2="12" y2="22" stroke="#e05a5a" stroke-width="1" ${dash}/><line x1="2" y1="12" x2="22" y2="12" stroke="#e05a5a" stroke-width="1" ${dash}/>`,
      );
    case "mi":
      return s(
        `<line x1="12" y1="2" x2="12" y2="22" stroke="#e05a5a" stroke-width="1" ${dash}/><line x1="2" y1="12" x2="22" y2="12" stroke="#e05a5a" stroke-width="1" ${dash}/><line x1="2" y1="2" x2="22" y2="22" stroke="#e05a5a" stroke-width="1" ${dash}/><line x1="22" y1="2" x2="2" y2="22" stroke="#e05a5a" stroke-width="1" ${dash}/>`,
      );
    case "fang":
      return s("");
    case "kong":
      return `<svg viewBox="0 0 24 24" width="30" height="30"><rect x="2" y="2" width="20" height="20" fill="none" stroke="#d4d4d8" stroke-width="1.4" stroke-dasharray="3 2"/></svg>`;
  }
}

/* ---------- 颜色选择 ---------- */
const gridColors = ["#22a94a", "#e05a5a", "#3b82f6", "#1a1a1a"];
const traceColors = ["#c9c9c9", "#b7d8b9", "#cfd8ea", "#e4c0c0"];
const strokeColors = ["#d43535", "#2456d4"];

function pickColor(list: string[], current: string): string {
  return list.includes(current) ? current : "#custom";
}

/* ---------- 动作 ---------- */
async function printCopybook() {
  window.print();
}

async function exportPdf() {
  if (!layout.value) return;
  if (!isTauri()) {
    message.value = "请在桌面应用内使用 PDF 导出（浏览器预览仅支持打印）";
    setTimeout(() => (message.value = ""), 3000);
    return;
  }
  try {
    const chars = extractChars(cfg.value.input, 50);
    const name = `字帖_${chars.slice(0, 4).join("") || "未命名"}.pdf`;
    const saved = await invoke<string | null>("export_pdf", {
      payload: buildPdfPayload(layout.value.pages, cfg.value, layout.value, name),
    });
    message.value = saved ? `已导出：${saved}` : "已取消导出";
  } catch (e) {
    message.value = `导出失败：${String(e)}`;
  }
  setTimeout(() => (message.value = ""), 4000);
}

function clearInput() {
  cfg.value.input = "";
}

/** 选中诗词后填入字帖内容（正文按句换行；渲染时自动过滤标点并去重取前 50 字） */
function pickPoem(p: Poem) {
  cfg.value.input = p.content.join("\n");
}

/* 数字输入框（空 = 自动） */
const colsText = computed({
  get: () => (cfg.value.cols > 0 ? String(cfg.value.cols) : ""),
  set: (v: string) => (cfg.value.cols = Math.max(0, parseInt(v) || 0)),
});
const rowsText = computed({
  get: () => (cfg.value.rows > 0 ? String(cfg.value.rows) : ""),
  set: (v: string) => (cfg.value.rows = Math.max(0, parseInt(v) || 0)),
});
const marginText = computed({
  get: () => String(cfg.value.marginMm),
  set: (v: string) => (cfg.value.marginMm = Math.min(40, Math.max(5, parseInt(v) || 14))),
});
</script>

<template>
  <div class="flex h-full">
    <!-- 左侧配置面板 -->
    <aside
      class="no-print w-[340px] shrink-0 overflow-y-auto border-r bg-background p-4 flex flex-col gap-4"
    >
      <div class="flex items-center justify-between">
        <h1 class="text-base font-semibold">字帖生成器</h1>
        <Tabs
          v-model="cfg.mode"
          :options="[
            { value: 'chars', label: '汉字贴' },
            { value: 'strokes', label: '笔顺贴' },
          ]"
        />
      </div>

      <!-- 字帖内容 -->
      <div class="flex flex-col gap-1.5">
        <div class="flex items-center justify-between">
          <div class="flex items-center gap-2">
            <Label>字帖内容</Label>
            <Button variant="outline" size="sm" @click="pickerOpen = true">选择 ...</Button>
          </div>
          <div class="flex items-center gap-2">
            <span class="text-xs text-muted-foreground">{{ charCount }}/50 字</span>
            <Button variant="outline" size="sm" @click="clearInput">清空</Button>
          </div>
        </div>
        <Textarea v-model="cfg.input" :rows="4" placeholder="输入汉字，如：一二三人口手" />
        <p v-if="cfg.mode === 'strokes' && missingStrokes.length" class="text-xs text-amber-600">
          以下字暂无笔顺数据：{{ missingStrokes.join(" ") }}
        </p>
      </div>

      <!-- 汉字贴选项 -->
      <div v-if="cfg.mode === 'chars'" class="flex flex-col gap-3">
        <div class="flex flex-col gap-1.5">
          <div class="flex justify-between">
            <Label>每字重复次数</Label>
            <span class="text-xs text-muted-foreground">{{ cfg.repeatCount }}</span>
          </div>
          <Slider v-model="cfg.repeatCount" :min="1" :max="12" />
        </div>
        <div class="flex items-center justify-between">
          <Label>显示拼音</Label>
          <Switch v-model="cfg.showPinyin" />
        </div>
      </div>

      <!-- 笔顺贴选项 -->
      <div v-else class="flex flex-col gap-3">
        <div class="flex items-center justify-between">
          <Label>笔画序号</Label>
          <Switch v-model="cfg.showStrokeNum" />
        </div>
        <div class="flex items-center justify-between">
          <Label>笔画名称</Label>
          <Switch v-model="cfg.showStrokeName" />
        </div>
        <div class="flex flex-col gap-1.5">
          <Label>包含页型</Label>
          <div class="grid grid-cols-2 gap-1.5 text-sm">
            <label class="flex items-center gap-2 rounded-md border p-2 cursor-pointer">
              <input v-model="cfg.strokePages.steps" type="checkbox" class="accent-[var(--primary)]" /> 笔顺分解页
            </label>
            <label class="flex items-center gap-2 rounded-md border p-2 cursor-pointer">
              <input v-model="cfg.strokePages.trace" type="checkbox" class="accent-[var(--primary)]" /> 描红页
            </label>
            <label class="flex items-center gap-2 rounded-md border p-2 cursor-pointer">
              <input v-model="cfg.strokePages.copy" type="checkbox" class="accent-[var(--primary)]" /> 临摹页
            </label>
            <label class="flex items-center gap-2 rounded-md border p-2 cursor-pointer">
              <input v-model="cfg.strokePages.blank" type="checkbox" class="accent-[var(--primary)]" /> 空白页
            </label>
          </div>
        </div>
      </div>

      <!-- 样式 -->
      <div class="flex flex-col gap-3 border-t pt-3">
        <div class="flex flex-col gap-1.5">
          <Label>字体</Label>
          <select
            v-model="cfg.fontFamily"
            class="flex h-9 w-full rounded-md border border-input bg-transparent px-3 py-1 text-sm shadow-sm transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
          >
            <option v-for="f in FONTS" :key="f.key" :value="f.key">{{ f.label }}</option>
          </select>
        </div>

        <div class="flex flex-col gap-1.5">
          <div class="flex justify-between">
            <Label>字体大小</Label>
            <span class="text-xs text-muted-foreground">{{ Math.round(cfg.fontSizePct * 100) }}%</span>
          </div>
          <Slider v-model="cfg.fontSizePct" :min="0.5" :max="0.95" :step="0.01" />
        </div>

        <div class="flex flex-col gap-1.5">
          <div class="flex justify-between">
            <Label>格子大小</Label>
            <span class="text-xs text-muted-foreground">{{ cfg.cellSizeMm }} mm</span>
          </div>
          <Slider v-model="cfg.cellSizeMm" :min="10" :max="20" :step="0.5" />
        </div>

        <div class="flex flex-col gap-1.5">
          <Label>格子类型</Label>
          <div class="flex gap-2">
            <button
              v-for="gt in gridTypes"
              :key="gt.value"
              type="button"
              class="rounded-md border p-1.5 cursor-pointer transition-colors"
              :class="cfg.gridType === gt.value ? 'border-[var(--primary)] bg-accent' : 'border-border hover:bg-accent/60'"
              :title="gt.label"
              @click="cfg.gridType = gt.value"
            >
              <span v-html="gridIcon(gt.value)" />
            </button>
          </div>
        </div>

        <div class="flex flex-col gap-1.5">
          <Label>格子颜色</Label>
          <div class="flex items-center gap-2">
            <button
              v-for="c in gridColors"
              :key="c"
              type="button"
              class="h-6 w-6 rounded-md border cursor-pointer"
              :class="cfg.gridColor === c ? 'ring-2 ring-ring ring-offset-1' : ''"
              :style="{ background: c }"
              @click="cfg.gridColor = c"
            />
            <input v-model="cfg.gridColor" type="color" class="h-6 w-8 cursor-pointer rounded border" title="自定义颜色" />
          </div>
        </div>

        <div class="flex flex-col gap-1.5">
          <Label>描红颜色</Label>
          <div class="flex items-center gap-2">
            <button
              v-for="c in traceColors"
              :key="c"
              type="button"
              class="h-6 w-6 rounded-md border cursor-pointer"
              :class="pickColor(traceColors, cfg.traceColor) === c ? 'ring-2 ring-ring ring-offset-1' : ''"
              :style="{ background: c }"
              @click="cfg.traceColor = c"
            />
            <input v-model="cfg.traceColor" type="color" class="h-6 w-8 cursor-pointer rounded border" title="自定义颜色" />
          </div>
        </div>

        <div class="flex flex-col gap-1.5">
          <div class="flex justify-between">
            <Label>描红浓度</Label>
            <span class="text-xs text-muted-foreground">{{ Math.round(cfg.traceOpacity * 100) }}%</span>
          </div>
          <Slider v-model="cfg.traceOpacity" :min="0.15" :max="1" :step="0.05" />
        </div>

        <div v-if="cfg.mode === 'strokes'" class="flex flex-col gap-1.5">
          <Label>笔顺颜色</Label>
          <div class="flex items-center gap-2">
            <button
              v-for="c in strokeColors"
              :key="c"
              type="button"
              class="h-6 w-6 rounded-md border cursor-pointer"
              :class="cfg.strokeColor === c ? 'ring-2 ring-ring ring-offset-1' : ''"
              :style="{ background: c }"
              @click="cfg.strokeColor = c"
            />
            <input v-model="cfg.strokeColor" type="color" class="h-6 w-8 cursor-pointer rounded border" title="自定义颜色" />
          </div>
        </div>

        <div class="grid grid-cols-3 gap-2">
          <div class="flex flex-col gap-1">
            <Label>每行字数</Label>
            <Input v-model="colsText" type="number" placeholder="自动" />
          </div>
          <div class="flex flex-col gap-1">
            <Label>每页行数</Label>
            <Input v-model="rowsText" type="number" placeholder="自动" />
          </div>
          <div class="flex flex-col gap-1">
            <Label>边距 mm</Label>
            <Input v-model="marginText" type="number" />
          </div>
        </div>
      </div>

      <!-- 操作 -->
      <div class="mt-auto flex gap-2 border-t pt-3">
        <Button variant="outline" class="flex-1" @click="printCopybook">打印</Button>
        <Button class="flex-1" :disabled="building" @click="exportPdf">导出 PDF</Button>
      </div>
      <p v-if="message" class="text-xs text-muted-foreground">{{ message }}</p>
    </aside>

    <!-- 右侧预览 -->
    <main class="print-area flex-1 overflow-y-auto bg-muted/60 p-6">
      <div class="mx-auto flex max-w-[760px] flex-col items-center gap-6">
        <div v-for="(svg, i) in svgs" :key="i" class="sheet">
          <div class="h-full w-full" v-html="svg" />
        </div>
        <p v-if="!svgs.length" class="no-print text-sm text-muted-foreground">输入汉字后自动生成预览…</p>
      </div>
    </main>
  </div>

  <PoetryPicker v-model="pickerOpen" @select="pickPoem" />
</template>
