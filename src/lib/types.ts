/** 字帖生成器核心类型定义 */

/** 格子类型：田字格 / 米字格 / 方格 / 空白格 */
export type GridType = "tian" | "mi" | "fang" | "kong";

/** 生成模式：汉字贴 / 汉字笔顺贴 */
export type Mode = "chars" | "strokes";

export interface Config {
  mode: Mode;
  /** 输入的汉字串（原始，渲染前过滤） */
  input: string;
  /** 每字重复次数（含首格示范） */
  repeatCount: number;
  /** 是否显示拼音 */
  showPinyin: boolean;
  /** 字体大小：字占格子的比例 0.5 ~ 0.95 */
  fontSizePct: number;
  /** 格子大小（毫米） */
  cellSizeMm: number;
  gridType: GridType;
  /** 格线颜色 */
  gridColor: string;
  /** 描红颜色（默认浅灰） */
  traceColor: string;
  /** 描红透明度 0.1 ~ 1 */
  traceOpacity: number;
  /** 笔顺颜色（红/蓝） */
  strokeColor: string;
  /** 示范字颜色 */
  demoColor: string;
  /** 笔顺贴：显示笔画序号 */
  showStrokeNum: boolean;
  /** 笔顺贴：显示笔画名称 */
  showStrokeName: boolean;
  /** 每行字数，0 = 根据页面自动计算 */
  cols: number;
  /** 每页行数，0 = 根据页面自动计算 */
  rows: number;
  /** 页边距（毫米） */
  marginMm: number;
  /** 笔顺贴：生成的页型开关 */
  strokePages: {
    /** 笔顺分解页 */
    steps: boolean;
    /** 描红页 */
    trace: boolean;
    /** 临摹页 */
    copy: boolean;
    /** 空白页 */
    blank: boolean;
  };
}

export const DEFAULT_CONFIG: Config = {
  mode: "chars",
  input: "字帖",
  repeatCount: 6,
  showPinyin: false,
  fontSizePct: 0.82,
  cellSizeMm: 14,
  gridType: "tian",
  gridColor: "#e05a5a",
  traceColor: "#c9c9c9",
  traceOpacity: 0.9,
  strokeColor: "#d43535",
  demoColor: "#1a1a1a",
  showStrokeNum: true,
  showStrokeName: true,
  cols: 0,
  rows: 0,
  marginMm: 14,
  strokePages: { steps: true, trace: true, copy: true, blank: true },
};

/** 单元格内容 */
export type CellContent =
  /** 示范字（实黑色，用于临摹参照） */
  | { kind: "demo"; char: string; pinyin: string }
  /** 描红字（浅色） */
  | { kind: "trace"; char: string; pinyin: string }
  /** 笔顺步骤格：显示前 step+1 笔 */
  | {
      kind: "step";
      char: string;
      strokes: string[];
      medians: [number, number][][];
      /** 逐笔名称（来自内置数据源的权威标注，缺失时由几何启发式兜底） */
      names?: string[];
      step: number;
      pinyin: string;
    }
  /** 空白练习格 */
  | { kind: "empty" };

export interface Page {
  cells: CellContent[];
}

/** 汉字笔顺数据（来自 hanzi-writer-data / Make Me a Hanzi，名称为内置标注数据） */
export interface StrokeData {
  strokes: string[];
  medians: [number, number][][];
  /** 逐笔名称，如 ["点","横钩","横",...] */
  names?: string[];
}

/** 过滤出汉字（支持扩展区），并限制数量 */
export function extractChars(input: string, max = 50): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const ch of input.replace(/\s+/g, "")) {
    if (!/\p{Script=Han}/u.test(ch)) continue;
    if (seen.has(ch)) continue;
    seen.add(ch);
    out.push(ch);
    if (out.length >= max) break;
  }
  return out;
}
