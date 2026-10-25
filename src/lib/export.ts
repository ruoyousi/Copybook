/**
 * PDF 导出：把布局转换为绘图指令（坐标单位 mm，页面左上角为原点，y 向下），
 * 交由 Rust 端渲染为矢量 PDF。字形文本由 Rust 用所选系统字体轮廓绘制。
 */
import type { Config, Page } from "./types";
import { fontDef } from "./types";
import type { Layout } from "./layout";
import { NAME_STRIP, PAGE_H, PAGE_W, PINYIN_STRIP } from "./layout";
import { glyphMap } from "./render";
import { strokeName } from "./strokeNames";

export type PdfOp =
  | {
      t: "line";
      x1: number;
      y1: number;
      x2: number;
      y2: number;
      color: string;
      w: number;
      dash?: number[];
    }
  | { t: "char"; ch: string; cx: number; cy: number; em: number; color: string; opacity: number }
  | { t: "text"; str: string; cx: number; cy: number; em: number; color: string; opacity: number }
  | {
      t: "strokePath";
      d: string;
      x: number;
      y: number;
      cell: number;
      pct: number;
      color: string;
      opacity: number;
      strokeOnly?: boolean;
      sw?: number;
    }
  | { t: "circle"; cx: number; cy: number; r: number; color: string; opacity: number };

export interface PdfPayload {
  path: string;
  /** 每页一组绘图指令 */
  pages: PdfOp[][];
  widthMm: number;
  heightMm: number;
  /** 正文字体文件名（Windows\Fonts 下），Rust 据此优先加载，缺字时逐字回退 */
  fontFile: string;
}

const r3 = (n: number) => Math.round(n * 1000) / 1000;

/** 把一页布局转换为绘图指令 */
export function pageToOps(page: Page, cfg: Config, layout: Layout): PdfOp[] {
  const ops: PdfOp[] = [];
  const innerW = PAGE_W - 2 * cfg.marginMm;
  const innerH = PAGE_H - 2 * cfg.marginMm;
  const gridW = layout.cols * layout.cell;
  const gridH = layout.rows * layout.pitchY;
  const startX = cfg.marginMm + Math.max(0, (innerW - gridW) / 2);
  const startY = cfg.marginMm + Math.max(0, (innerH - gridH) / 2);
  const c = layout.cell;
  const numSize = Math.max(1.6, c * 0.16);
  const nameStrip = cfg.mode === "strokes" && cfg.showStrokeName ? NAME_STRIP : 0;

  for (let row = 0; row < layout.rows; row++) {
    for (let col = 0; col < layout.cols; col++) {
      const idx = row * layout.cols + col;
      const x = startX + col * c;
      const y = startY + row * layout.pitchY + (cfg.showPinyin ? PINYIN_STRIP : 0);
      const cell = page.cells[idx];

      // 格线
      if (cfg.gridType !== "kong") {
        const gc = cfg.gridColor;
        if (cfg.gridType === "tian" || cfg.gridType === "mi") {
          ops.push({ t: "line", x1: x + c / 2, y1: y, x2: x + c / 2, y2: y + c, color: gc, w: 0.15, dash: [1.1, 0.8] });
          ops.push({ t: "line", x1: x, y1: y + c / 2, x2: x + c, y2: y + c / 2, color: gc, w: 0.15, dash: [1.1, 0.8] });
        }
        if (cfg.gridType === "mi") {
          ops.push({ t: "line", x1: x, y1: y, x2: x + c, y2: y + c, color: gc, w: 0.15, dash: [1.1, 0.8] });
          ops.push({ t: "line", x1: x + c, y1: y, x2: x, y2: y + c, color: gc, w: 0.15, dash: [1.1, 0.8] });
        }
        ops.push({ t: "line", x1: x, y1: y, x2: x + c, y2: y, color: gc, w: 0.28 });
        ops.push({ t: "line", x1: x + c, y1: y, x2: x + c, y2: y + c, color: gc, w: 0.28 });
        ops.push({ t: "line", x1: x + c, y1: y + c, x2: x, y2: y + c, color: gc, w: 0.28 });
        ops.push({ t: "line", x1: x, y1: y + c, x2: x, y2: y, color: gc, w: 0.28 });
      }

      if (!cell) continue;

      if (cell.kind === "demo" || cell.kind === "trace") {
        ops.push({
          t: "char",
          ch: cell.char,
          cx: r3(x + c / 2),
          cy: r3(y + c / 2),
          em: r3(c * cfg.fontSizePct),
          color: cell.kind === "demo" ? cfg.demoColor : cfg.traceColor,
          opacity: cell.kind === "demo" ? 1 : cfg.traceOpacity,
        });
      } else if (cell.kind === "step") {
        const g = glyphMap(x, y, c, cfg.fontSizePct);
        for (let i = 0; i < cell.strokes.length; i++) {
          const done = i < cell.step;
          const cur = i === cell.step;
          ops.push({
            t: "strokePath",
            d: cell.strokes[i],
            x,
            y,
            cell: c,
            pct: cfg.fontSizePct,
            color: done ? cfg.traceColor : cur ? cfg.strokeColor : "#d9d9d9",
            opacity: done ? Math.min(1, cfg.traceOpacity * 0.55) : 1,
            strokeOnly: !done && !cur,
            sw: 0.12,
          });
        }
        if (cfg.showStrokeNum) {
          for (let i = 0; i <= cell.step; i++) {
            const med = cell.medians[i];
            if (!med || med.length === 0) continue;
            const s = g.s;
            const nx = g.x + g.ox + med[0][0] * s;
            const ny = g.y + g.oy + (900 - med[0][1]) * s;
            ops.push({
              t: "circle",
              cx: r3(nx),
              cy: r3(ny),
              r: r3(numSize * 0.75),
              color: i === cell.step ? cfg.strokeColor : "#9a9a9a",
              opacity: 1,
            });
            ops.push({
              t: "char",
              ch: String(i + 1),
              cx: r3(nx),
              cy: r3(ny),
              em: r3(numSize),
              color: "#ffffff",
              opacity: 1,
            });
          }
        }
        if (cfg.showStrokeName) {
          const name = cell.names?.[cell.step] ?? strokeName(cell.medians[cell.step] ?? []);
          ops.push({
            t: "text",
            str: name,
            cx: r3(x + c / 2),
            cy: r3(y + c + nameStrip / 2),
            em: r3(Math.min(2.8, c * 0.2)),
            color: "#666666",
            opacity: 1,
          });
        }
      }

      // 拼音
      if (cfg.showPinyin && cell.kind !== "empty") {
        const py = cell.kind === "step" || "pinyin" in cell ? cell.pinyin : "";
        if (py) {
          ops.push({
            t: "text",
            str: py,
            cx: r3(x + c / 2),
            cy: r3(y - PINYIN_STRIP / 2),
            em: r3(Math.min(3.2, c * 0.24)),
            color: "#4a4a4a",
            opacity: 1,
          });
        }
      }
    }
  }
  return ops;
}

export function buildPdfPayload(pages: Page[], cfg: Config, layout: Layout, path: string): PdfPayload {
  return {
    path,
    pages: pages.map((p) => pageToOps(p, cfg, layout)),
    widthMm: PAGE_W,
    heightMm: PAGE_H,
    fontFile: fontDef(cfg.fontFamily).file,
  };
}
