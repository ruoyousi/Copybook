/** 字帖生成器核心类型定义 */

/** 格子类型：田字格 / 米字格 / 方格 / 空白格 */
export type GridType = "tian" | "mi" | "fang" | "kong";

/** 生成模式：汉字贴 / 汉字笔顺贴 */
export type Mode = "chars" | "strokes";

/**
 * 系统字体白名单（最小版：固定映射，不枚举用户字体目录）。
 * - label：下拉框显示名
 * - file：Windows\Fonts 下的字体文件名（PDF 导出端 Rust 据此读轮廓）
 * - stack：SVG 预览的 CSS font-family（中文系统名优先，英文名 + serif 兜底）
 */
export interface FontDef {
  key: string;
  label: string;
  file: string;
  stack: string;
}

export const FONTS: FontDef[] = [
  { key: "kaiti", label: "楷体", file: "simkai.ttf", stack: "'楷体','KaiTi','STKaiti',serif" },
  { key: "stkaiti", label: "华文楷体", file: "STKAITI.TTF", stack: "'华文楷体','STKaiti',serif" },
  { key: "xingkai", label: "华文行楷", file: "STXINGKA.TTF", stack: "'华文行楷','STXingka',serif" },
  { key: "fangsong", label: "仿宋", file: "simfang.ttf", stack: "'仿宋','FangSong',serif" },
  { key: "heiti", label: "黑体", file: "simhei.ttf", stack: "'黑体','SimHei',serif" },
  { key: "songti", label: "宋体", file: "simsun.ttc", stack: "'宋体','SimSun',serif" },
  { key: "yahei", label: "微软雅黑", file: "msyh.ttc", stack: "'微软雅黑','Microsoft YaHei',serif" },
  { key: "lisu", label: "隶书", file: "SIMLI.TTF", stack: "'隶书','LiSu',serif" },
  { key: "youyuan", label: "幼圆", file: "SIMYOU.TTF", stack: "'幼圆','YouYuan',serif" },
  { key: "shuti", label: "方正舒体", file: "FZSTK.TTF", stack: "'方正舒体','FZShuTi',serif" },
];

/** 按 key 取字体定义，找不到时回退楷体 */
export function fontDef(key: string): FontDef {
  return FONTS.find((f) => f.key === key) ?? FONTS[0];
}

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
  /** 正文字体（FONTS 白名单 key，默认楷体） */
  fontFamily: string;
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
  fontFamily: "kaiti",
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
