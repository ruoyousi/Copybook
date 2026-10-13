import { extractChars, type CellContent, type Config, type Page } from "./types";
import { getStrokeData } from "./strokes";
import { getPinyin } from "./pinyin";

/** A4 纵向页面尺寸（毫米） */
export const PAGE_W = 210;
export const PAGE_H = 297;

/** 拼音条高度（毫米） */
export const PINYIN_STRIP = 5;
/** 笔画名称条高度（毫米） */
export const NAME_STRIP = 4;

export interface Layout {
  cols: number;
  rows: number;
  /** 格子边长 mm */
  cell: number;
  /** 行距 = 格子 + 上方拼音条 + 下方名称条 */
  pitchY: number;
  pages: Page[];
}

function chunk<T>(arr: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < arr.length; i += size) out.push(arr.slice(i, i + size));
  return out.length > 0 ? out : [[]];
}

/** 计算网格参数 */
function gridOf(cfg: Config): { cols: number; rows: number; pitchY: number } {
  const innerW = PAGE_W - 2 * cfg.marginMm;
  const innerH = PAGE_H - 2 * cfg.marginMm;
  const nameStrip = cfg.mode === "strokes" && cfg.showStrokeName ? NAME_STRIP : 0;
  const pitchY = cfg.cellSizeMm + (cfg.showPinyin ? PINYIN_STRIP : 0) + nameStrip;
  const maxCols = Math.max(1, Math.floor(innerW / cfg.cellSizeMm));
  const maxRows = Math.max(1, Math.floor(innerH / pitchY));
  const cols = Math.max(1, Math.min(cfg.cols > 0 ? cfg.cols : maxCols, maxCols));
  const rows = Math.max(1, Math.min(cfg.rows > 0 ? cfg.rows : maxRows, maxRows));
  return { cols, rows, pitchY };
}

/**
 * 生成字帖布局。
 *
 * 汉字贴：所有字连续排版（与截图版式一致）。
 * 笔顺贴：每个字独立分页（分解页 → 描红页 → 临摹页 → 空白页）。
 */
export async function buildLayout(cfg: Config): Promise<Layout> {
  const { cols, rows, pitchY } = gridOf(cfg);
  const perPage = cols * rows;
  const chars = extractChars(cfg.input, 50);
  const cell = cfg.cellSizeMm;

  /** 每组 = 一个字符的格子序列（笔顺贴按组分页，汉字贴连续） */
  const groups: CellContent[][] = [];

  if (cfg.mode === "chars") {
    const all: CellContent[] = [];
    for (const ch of chars) {
      const py = cfg.showPinyin ? await getPinyin(ch) : "";
      all.push({ kind: "demo", char: ch, pinyin: py });
      for (let i = 1; i < cfg.repeatCount; i++) {
        all.push({ kind: "trace", char: ch, pinyin: "" });
      }
    }
    groups.push(all);
  } else {
    for (const ch of chars) {
      const data = await getStrokeData(ch);
      const py = cfg.showPinyin ? await getPinyin(ch) : "";
      if (!data) {
        // 无笔顺数据的生僻字：退化为描红样式
        groups.push([
          { kind: "demo", char: ch, pinyin: py },
          ...Array.from({ length: cfg.repeatCount - 1 }, () => ({ kind: "trace", char: ch, pinyin: "" }) as CellContent),
        ]);
      } else {
        // 笔顺贴：每种页型独立成页（分解 → 描红 → 临摹 → 空白）
        if (cfg.strokePages.steps) {
          const stepCells: CellContent[] = data.strokes.map((_, s) => ({
            kind: "step",
            char: ch,
            strokes: data.strokes,
            medians: data.medians,
            names: data.names,
            step: s,
            pinyin: py,
          }));
          for (const part of chunk(stepCells, perPage)) groups.push(part);
        }
        if (cfg.strokePages.trace) {
          groups.push(
            Array.from({ length: cfg.repeatCount }, () => ({ kind: "trace", char: ch, pinyin: "" }) as CellContent),
          );
        }
        if (cfg.strokePages.copy) {
          groups.push([
            { kind: "demo", char: ch, pinyin: "" },
            ...Array.from({ length: cfg.repeatCount - 1 }, () => ({ kind: "trace", char: ch, pinyin: "" }) as CellContent),
          ]);
        }
      }
      if (cfg.strokePages.blank) {
        groups.push(new Array(perPage).fill(0).map(() => ({ kind: "empty" }) as CellContent));
      }
    }
  }

  const pages: Page[] = [];
  for (const g of groups) {
    for (const part of chunk(g, perPage)) {
      pages.push({ cells: part });
    }
  }
  if (pages.length === 0) pages.push({ cells: [] });

  return { cols, rows, cell, pitchY, pages };
}
