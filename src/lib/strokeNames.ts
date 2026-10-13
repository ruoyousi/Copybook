/**
 * 笔画名称启发式识别 v2。
 *
 * 开源笔顺数据（Make Me a Hanzi）只提供笔画轮廓与中线坐标，不含笔画名称。
 * 本模块基于中线（medians）几何特征做规则识别：
 *   1. 屏幕坐标系归一（数据 y 向上 → 屏幕 y 向下）；
 *   2. Ramer–Douglas–Peucker 折线简化，提取拐点（平滑曲线保留端点，抖动被消除）；
 *   3. 段方向连续角度分类（横/竖/撇/捺/点/提）；
 *   4. 「主段序列 + 末端短钩 + 段长比例」查表匹配标准笔画名称。
 *
 * 覆盖《GB13000.1 字符集汉字笔顺规范》常用笔画名称；生僻变体归入近似名称。
 */

type Pt = [number, number];
/** 屏幕方向（y 向下） */
type Dir = "H" | "SE" | "V" | "SW" | "W" | "NW" | "N" | "NE";

interface Seg {
  dir: Dir;
  len: number;
}

/** 汉字数据视口，字形区高度约 900 */
const BOX = 900;

/** 屏幕方向分类（连续角度，屏幕坐标 y 向下） */
function dirOf(dx: number, dy: number): Dir {
  const a = (Math.atan2(dy, dx) * 180) / Math.PI; // 0=E, 90=S, ±180=W
  if (a >= -28 && a < 28) return "H";
  if (a >= 28 && a < 68) return "SE";
  if (a >= 68 && a < 112) return "V";
  if (a >= 112 && a < 152) return "SW";
  if (a >= 152 || a < -152) return "W";
  if (a >= -68 && a < -28) return "NE";
  if (a >= -112 && a < -68) return "N";
  return "NW";
}

/** 点到线段距离 */
function ptSegDist(p: Pt, a: Pt, b: Pt): number {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const len2 = dx * dx + dy * dy;
  if (len2 === 0) return Math.hypot(p[0] - a[0], p[1] - a[1]);
  let t = ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / len2;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(p[0] - (a[0] + t * dx), p[1] - (a[1] + t * dy));
}

/** Ramer–Douglas–Peucker 折线简化 */
function rdp(pts: Pt[], eps: number): Pt[] {
  if (pts.length <= 2) return pts.slice();
  let maxD = -1;
  let idx = 0;
  const first = pts[0];
  const last = pts[pts.length - 1];
  for (let i = 1; i < pts.length - 1; i++) {
    const d = ptSegDist(pts[i], first, last);
    if (d > maxD) {
      maxD = d;
      idx = i;
    }
  }
  if (maxD > eps) {
    const left = rdp(pts.slice(0, idx + 1), eps);
    const right = rdp(pts.slice(idx), eps);
    return left.slice(0, -1).concat(right);
  }
  return [first, last];
}

/** 中线 → 屏幕坐标段序列 */
function segments(median: Pt[]): Seg[] {
  // 数据 y 向上 → 屏幕 y 向下
  const pts: Pt[] = median.map((p) => [p[0], BOX - p[1]]);
  if (pts.length < 2) return [];
  let total = 0;
  for (let i = 1; i < pts.length; i++) {
    total += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
  }
  if (total <= 0) return [];

  const simplified = rdp(pts, Math.max(total * 0.05, 9));
  const segs: Seg[] = [];
  for (let i = 1; i < simplified.length; i++) {
    const dx = simplified[i][0] - simplified[i - 1][0];
    const dy = simplified[i][1] - simplified[i - 1][1];
    const len = Math.hypot(dx, dy);
    if (len < 1e-6) continue;
    const dir = dirOf(dx, dy);
    const prev = segs[segs.length - 1];
    if (prev && prev.dir === dir) {
      prev.len += len;
      continue;
    }
    segs.push({ dir, len });
  }
  return segs;
}

const opposite: Record<string, string> = {
  H: "W",
  W: "H",
  V: "N",
  N: "V",
  SW: "NE",
  NE: "SW",
  SE: "NW",
  NW: "SE",
};

/** 两方向是否急转（非同一象限） */
function sharp(a: Dir, b: Dir): boolean {
  if (a === b || opposite[a] === b) return true;
  const order: Dir[] = ["H", "SE", "V", "SW", "W", "NW", "N", "NE"];
  const d = Math.abs(order.indexOf(a) - order.indexOf(b));
  return Math.min(d, 8 - d) >= 1;
}

/**
 * 主段与钩拆分：
 * - 末段短（< 24% 总长）且与前段急转 → 视为「钩」
 * - 首段短且与后段急转 → 丢弃（起笔顿笔抖动）
 */
function splitHook(segs: Seg[]): { mains: Seg[]; hook: boolean } {
  let list = segs.slice();
  const totalLen = list.reduce((s, x) => s + x.len, 0);

  while (list.length >= 2 && list[0].len < totalLen * 0.16 && sharp(list[0].dir, list[1].dir)) {
    list = list.slice(1);
  }

  let hook = false;
  if (list.length >= 2) {
    const last = list[list.length - 1];
    const prev = list[list.length - 2];
    if (last.len < totalLen * 0.24 && sharp(prev.dir, last.dir)) hook = true;
  }
  return { mains: hook ? list.slice(0, -1) : list, hook };
}

/** 名称匹配 */
function match(segs: Seg[]): string {
  const totalLen = segs.reduce((s, x) => s + x.len, 0);
  const { mains, hook } = splitHook(segs);
  const m = mains.map((s) => s.dir);
  const lens = mains.map((s) => s.len);
  const lastLen = lens[lens.length - 1] ?? 0;
  const isShortLast = lens.length >= 2 && lastLen < lens[lens.length - 2] * 0.5;

  // ---------- 单段 ----------
  if (m.length === 1) {
    switch (m[0]) {
      case "H":
      case "W":
        return "横";
      case "V":
      case "N":
        return hook ? "竖钩" : "竖";
      case "SW":
        return "撇";
      case "NE":
        return totalLen < BOX * 0.2 ? "点" : "提";
      case "SE":
        if (totalLen < BOX * 0.22) return "点";
        return hook ? "斜钩" : "捺";
      default:
        return "撇";
    }
  }

  // ---------- 双段 ----------
  if (m.length === 2) {
    const [a, b] = m;
    if (a === "H") {
      if (b === "V") return hook ? "横折钩" : "横折";
      if (b === "SW") return isShortLast || hook ? "横钩" : "横撇";
      if (b === "SE") return hook ? "横折弯钩" : "横折";
      if (b === "NE") return "横折提";
      return "横折";
    }
    if (a === "V" || a === "N") {
      if (b === "NE") return "竖提";
      if (b === "H") return hook ? "竖弯钩" : "竖折";
      if (b === "SE") return hook ? "竖弯钩" : "竖折";
      if (b === "SW") return hook ? "竖钩" : "撇";
      if (b === "N" || b === "NW") return "竖钩";
      if (b === "W") return "竖折";
      return hook ? "竖钩" : "竖";
    }
    if (a === "SW" || a === "W") {
      if (b === "H") return "撇折";
      if (b === "SE") return "撇点";
      return "撇";
    }
    if (a === "SE") {
      if (b === "N" || b === "NW" || b === "NE" || b === "V") return "斜钩";
      return "捺";
    }
    if (a === "NE" && b === "H") return "提";
    return "折";
  }

  // ---------- 三段 ----------
  if (m.length === 3) {
    const [a, b, c] = m;
    if (a === "H") {
      if (b === "V" && c === "NE") return "横折提";
      if (b === "V" && c === "H") return "横折折";
      if (b === "V") return "横折钩";
      if (b === "SW") return "横撇";
      return "横折";
    }
    if (a === "V" || a === "N") {
      if (b === "H" && (c === "NE" || c === "N")) return "竖弯钩";
      if (b === "H") return "竖折折";
      if (b === "SE" && (c === "NE" || c === "N")) return "竖弯钩";
      if (b === "SE") return "竖折";
      if (b === "SW" && c === "H") return "竖折撇";
      return hook ? "竖钩" : "竖";
    }
    if (a === "SW") {
      if (b === "H") return "撇折";
      return "撇";
    }
    if (a === "SE") return "斜钩";
    return "折";
  }

  // ---------- 四段及以上 ----------
  const key = m.join("+");
  const table: Record<string, string> = {
    "H+V+H+SE": "横折折撇",
    "H+V+H+V": "横折折折",
    "H+V+H+NE": "横折折折钩",
    "H+V+H+SW": "横折折撇",
    "V+H+SE+V": "竖折折钩",
    "V+H+H+SE": "竖折折",
    "V+SE+V+H": "竖折折钩",
    "SW+H+SE+H": "撇折",
    "H+SW+H+H": "横撇",
  };
  if (table[key]) return table[key];
  if (m[0] === "H" && m[1] === "V") return "横折钩";
  if (m[0] === "V" || m[0] === "N") return "竖折折钩";
  if (m[0] === "SW") return "撇折";
  return "折";
}

const cache = new Map<string, string>();

/** 识别一笔的名称（纯几何启发式）。median 为 hanzi-writer-data 坐标（1024 格，y 向上）。 */
export function strokeName(median: Pt[]): string {
  if (!median || median.length === 0) return "点";
  const key = median.map((p) => `${p[0]},${p[1]}`).join(";");
  const hit = cache.get(key);
  if (hit) return hit;
  let name = "折";
  try {
    const segs = segments(median);
    name = segs.length === 0 ? "点" : match(segs);
  } catch {
    name = "折";
  }
  cache.set(key, name);
  return name;
}

/* ------------------------------------------------------------------ */
/* 混合方案：权威名称（cnchar 数据集）+ 几何消歧                        */
/* ------------------------------------------------------------------ */

export interface GeoFeat {
  totalLen: number;
  chordLen: number;
  /** 弦与水平方向的夹角（度，0~180，屏幕 y 向下） */
  chordAngle: number;
  /** 最大偏离弦的距离 / 弦长：越大越弯 */
  curvature: number;
  /** 末段长度 / 总长 */
  tailRatio: number;
  /** 简化后的段方向序列 */
  dirs: Dir[];
}

export function geoFeat(median: Pt[]): GeoFeat {
  const pts: Pt[] = median.map((p) => [p[0], BOX - p[1]]);
  const first = pts[0];
  const last = pts[pts.length - 1];
  const chordLen = Math.hypot(last[0] - first[0], last[1] - first[1]);
  let maxDev = 0;
  for (const p of pts) maxDev = Math.max(maxDev, ptSegDist(p, first, last));
  const chordAngle = Math.abs((Math.atan2(last[1] - first[1], last[0] - first[0]) * 180) / Math.PI);
  const segs = segments(median);
  const totalLen = segs.reduce((s, x) => s + x.len, 0) || chordLen;
  const tailRatio = segs.length >= 2 ? segs[segs.length - 1].len / totalLen : 0;
  return {
    totalLen,
    chordLen,
    chordAngle,
    curvature: chordLen > 0 ? maxDev / chordLen : 0,
    tailRatio,
    dirs: segs.map((s) => s.dir),
  };
}

/** cnchar 数据集中记号相同的歧义笔画（与 cnchar 笔画字母表一致） */
const AMBIGUOUS: Record<string, string[]> = {
  "横撇|横钩": ["横撇", "横钩"],
  "斜钩|卧钩": ["斜钩", "卧钩"],
  "横折弯|横折折": ["横折折", "横折弯"],
  "横折折折钩|横撇弯钩": ["横折折折钩", "横撇弯钩"],
  "竖折折|竖折撇": ["竖折折", "竖折撇"],
  // cnchar 未区分竖折/竖弯，统一标记为「竖弯」，由几何裁决
  竖弯: ["竖折", "竖弯"],
  // cnchar 命名变体归一
  横斜钩: ["横折弯钩"],
};

/**
 * 把数据源给出的笔画名称与几何特征结合，输出最终名称。
 * @param median 该笔中线（hanzi-writer 坐标）
 * @param cnName cnchar 数据集给出的名称（可能含歧义记号或缺失）
 */
export function resolveStrokeName(median: Pt[], cnName?: string): string {
  if (!median || median.length === 0) return "点";
  if (!cnName) return strokeName(median);
  const base = cnName.replace(/\d+$/, "").trim();
  const cands = AMBIGUOUS[base];
  if (!cands) {
    return base;
  }
  const f = geoFeat(median);
  switch (cands.join("|")) {
    case "横撇|横钩":
      // 横撇：末段撇笔画向下延伸，整体弦明显下倾；横钩：横向为主，仅末端短钩
      return f.chordAngle >= 15 ? "横撇" : "横钩";
    case "斜钩|卧钩":
      // 卧钩：整体平缓（弦较水平）；斜钩：陡斜
      return f.chordAngle < 42 ? "卧钩" : "斜钩";
    case "竖折|竖弯":
      // 竖折：竖与横之间为直角硬折；竖弯：存在中间过渡段（平滑弧）
      return f.dirs.length >= 3 && f.dirs.some((d) => d === "SE" || d === "NE")
        ? "竖弯"
        : "竖折";
    case "横折折|横折弯":
      return f.curvature > 0.16 ? "横折弯" : "横折折";
    case "竖折折|竖折撇":
      return f.dirs[f.dirs.length - 1] === "SW" ? "竖折撇" : "竖折折";
    default:
      return cands[0];
  }
}

// 供测试使用
export const __internals = { segments, splitHook, rdp, dirOf };

