import { invoke, isTauri } from "./tauri";
import type { StrokeData } from "./types";
import devFallback from "./dev-fallback.json";

type RawEntry = { s: string[]; m: [number, number][][]; n?: string[] };
type RawData = Record<string, RawEntry>;

/** 浏览器预览用的常用字数据（54 字，含笔画名称）；Tauri 环境走 Rust 加载完整数据 */
export const DEV_FALLBACK: RawData = devFallback as unknown as RawData;

const cache = new Map<string, StrokeData | null>();

function toStrokeData(entry: RawEntry): StrokeData {
  return { strokes: entry.s, medians: entry.m, names: entry.n };
}

/** 加载单个汉字的笔顺数据（Tauri 环境由 Rust 读取内置数据源） */
export async function getStrokeData(ch: string): Promise<StrokeData | null> {
  if (cache.has(ch)) return cache.get(ch)!;
  let data: StrokeData | null = null;
  if (isTauri()) {
    try {
      const d = await invoke<StrokeData | null>("get_stroke_data", { ch });
      if (d && Array.isArray(d.strokes) && d.strokes.length > 0) data = d;
    } catch {
      data = null;
    }
  }
  if (!data) {
    const fb = DEV_FALLBACK[ch];
    data = fb ? toStrokeData(fb) : null;
  }
  cache.set(ch, data);
  return data;
}
