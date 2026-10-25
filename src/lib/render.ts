import { strokeName } from "./strokeNames";
import { NAME_STRIP, PAGE_H, PAGE_W, PINYIN_STRIP, type Layout } from "./layout";
import { fontDef, type CellContent, type Config } from "./types";

/** hanzi-writer 数据视口与字形区高度 */
export const HANZI_VIEW = 1024;
export const GLYPH_H = 900;

/** 正文字体栈：按 cfg.fontFamily 取白名单映射，回退楷体 */
export function fontStack(key: string): string {
  return fontDef(key).stack;
}

export interface GlyphMap {
  s: number;
  ox: number;
  oy: number;
  x: number;
  y: number;
}

/**
 * 计算把 1024 视口字形映射进格子（左上角 x,y，边长 cell）的变换。
 * 数据 y 轴向上：screenY = y + oy + (900 - uy) * s
 */
export function glyphMap(x: number, y: number, cell: number, fontSizePct: number): GlyphMap {
  const s = (cell * fontSizePct) / GLYPH_H;
  return {
    s,
    ox: (cell - HANZI_VIEW * s) / 2,
    oy: (cell - GLYPH_H * s) / 2,
    x,
    y,
  };
}

export function mapX(g: GlyphMap, ux: number): number {
  return g.x + g.ox + ux * g.s;
}
export function mapY(g: GlyphMap, uy: number): number {
  return g.y + g.oy + (GLYPH_H - uy) * g.s;
}

/** 解析 SVG path（M/L/C/Q/Z 绝对指令），经映射后重新序列化 */
export function transformPath(d: string, g: GlyphMap, toStr: (n: number) => string): string {
  const tokens = d.match(/[MLCQZ]|-?\d+(?:\.\d+)?/g) ?? [];
  let out = "";
  let i = 0;
  const next = () => parseFloat(tokens[i++]);
  const pair = () => {
    const ux = next();
    const uy = next();
    return [mapX(g, ux), mapY(g, uy)];
  };
  const fmt = (p: number[]) => `${toStr(p[0])} ${toStr(p[1])}`;
  while (i < tokens.length) {
    const cmd = tokens[i++];
    switch (cmd) {
      case "M":
        out += `M ${fmt(pair())}`;
        break;
      case "L":
        out += `L ${fmt(pair())}`;
        break;
      case "Q":
        out += `Q ${fmt(pair())} ${fmt(pair())}`;
        break;
      case "C":
        out += `C ${fmt(pair())} ${fmt(pair())} ${fmt(pair())}`;
        break;
      case "Z":
        out += "Z";
        break;
      default:
        break;
    }
    out += " ";
  }
  return out.trim();
}

function esc(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

const f = (n: number) => (Math.round(n * 1000) / 1000).toString();

/** 画单个格子的格线 */
function gridLines(cfg: Config, x: number, y: number, c: number): string {
  if (cfg.gridType === "kong") return "";
  const col = esc(cfg.gridColor);
  const dash = 'stroke-dasharray="1.1 0.8"';
  let inner = "";
  if (cfg.gridType === "tian" || cfg.gridType === "mi") {
    inner += `<line x1="${f(x + c / 2)}" y1="${f(y)}" x2="${f(x + c / 2)}" y2="${f(y + c)}" stroke="${col}" stroke-width="0.15" ${dash}/>`;
    inner += `<line x1="${f(x)}" y1="${f(y + c / 2)}" x2="${f(x + c)}" y2="${f(y + c / 2)}" stroke="${col}" stroke-width="0.15" ${dash}/>`;
  }
  if (cfg.gridType === "mi") {
    inner += `<line x1="${f(x + c)}" y1="${f(y)}" x2="${f(x)}" y2="${f(y + c)}" stroke="${col}" stroke-width="0.15" ${dash}/>`;
    inner += `<line x1="${f(x)}" y1="${f(y)}" x2="${f(x + c)}" y2="${f(y + c)}" stroke="${col}" stroke-width="0.15" ${dash}/>`;
  }
  const border = `<rect x="${f(x)}" y="${f(y)}" width="${f(c)}" height="${f(c)}" fill="none" stroke="${col}" stroke-width="0.28"/>`;
  return border + inner;
}

/** 画一个格子的内容 */
function cellSvg(cell: CellContent, cfg: Config, x: number, y: number, c: number): string {
  let out = "";
  const g = glyphMap(x, y, c, cfg.fontSizePct);
  const numSize = Math.max(1.6, c * 0.16);
  const font = fontStack(cfg.fontFamily);

  if (cell.kind === "demo" || cell.kind === "trace") {
    // 示范/描红字用所选系统字体渲染（覆盖全部汉字，与打印一致）
    const fill = cell.kind === "demo" ? esc(cfg.demoColor) : esc(cfg.traceColor);
    const op = cell.kind === "demo" ? 1 : cfg.traceOpacity;
    const fs = c * cfg.fontSizePct;
    out += `<text x="${f(x + c / 2)}" y="${f(y + c / 2)}" font-size="${f(fs)}" fill="${fill}" fill-opacity="${op}" text-anchor="middle" dominant-baseline="central" font-family="${font}">${esc(cell.char)}</text>`;
  } else if (cell.kind === "step") {
    // 已完成笔画淡显，当前笔画用笔顺色，未写笔画显示浅色轮廓
    for (let i = 0; i < cell.strokes.length; i++) {
      const d = transformPath(cell.strokes[i], g, f);
      if (i < cell.step) {
        out += `<path d="${d}" fill="${esc(cfg.traceColor)}" fill-opacity="${Math.min(1, cfg.traceOpacity * 0.55)}"/>`;
      } else if (i === cell.step) {
        out += `<path d="${d}" fill="${esc(cfg.strokeColor)}"/>`;
      } else {
        out += `<path d="${d}" fill="none" stroke="#d9d9d9" stroke-width="0.12"/>`;
      }
    }
    if (cfg.showStrokeNum) {
      for (let i = 0; i <= cell.step; i++) {
        const med = cell.medians[i];
        if (!med || med.length === 0) continue;
        const nx = mapX(g, med[0][0]);
        const ny = mapY(g, med[0][1]);
        const cur = i === cell.step;
        out += `<circle cx="${f(nx)}" cy="${f(ny)}" r="${f(numSize * 0.75)}" fill="${cur ? esc(cfg.strokeColor) : "#9a9a9a"}"/>`;
        out += `<text x="${f(nx)}" y="${f(ny + numSize * 0.36)}" font-size="${f(numSize)}" fill="#ffffff" text-anchor="middle" font-family="Arial, sans-serif">${i + 1}</text>`;
      }
    }
  }

  // 拼音条
  if (cfg.showPinyin && cell.kind !== "empty") {
    const py = cell.kind === "step" || "pinyin" in cell ? cell.pinyin : "";
    if (py) {
      out += `<text x="${f(x + c / 2)}" y="${f(y - PINYIN_STRIP + 3.4)}" font-size="${f(Math.min(3.2, c * 0.24))}" fill="#4a4a4a" text-anchor="middle" font-family="${font}">${esc(py)}</text>`;
    }
  }
  // 笔画名称条
  if (cfg.showStrokeName && cell.kind === "step") {
    const name = cell.names?.[cell.step] ?? strokeName(cell.medians[cell.step] ?? []);
    out += `<text x="${f(x + c / 2)}" y="${f(y + c + NAME_STRIP - 0.8)}" font-size="${f(Math.min(2.8, c * 0.2))}" fill="#666666" text-anchor="middle" font-family="${font}">${esc(name)}</text>`;
  }
  return out;
}

/** 渲染一页为 SVG 字符串（viewBox 单位 = mm，所见即打印所得） */
export function renderPageSvg(
  page: { cells: CellContent[] },
  cfg: Config,
  layout: Layout,
): string {
  const innerW = PAGE_W - 2 * cfg.marginMm;
  const innerH = PAGE_H - 2 * cfg.marginMm;
  const gridW = layout.cols * layout.cell;
  const gridH = layout.rows * layout.pitchY;
  const startX = cfg.marginMm + Math.max(0, (innerW - gridW) / 2);
  const startY = cfg.marginMm + Math.max(0, (innerH - gridH) / 2);

  let body = "";
  const c = layout.cell;
  for (let r = 0; r < layout.rows; r++) {
    for (let col = 0; col < layout.cols; col++) {
      const idx = r * layout.cols + col;
      const x = startX + col * c;
      const y = startY + r * layout.pitchY + (cfg.showPinyin ? PINYIN_STRIP : 0);
      body += gridLines(cfg, x, y, c);
      const cell = page.cells[idx];
      if (cell) body += cellSvg(cell, cfg, x, y, c);
    }
  }

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${PAGE_W} ${PAGE_H}" width="100%" preserveAspectRatio="xMidYMid meet"><rect x="0" y="0" width="${PAGE_W}" height="${PAGE_H}" fill="#ffffff"/>${body}</svg>`;
}
