/** 拼音工具：使用 pinyin-pro 离线注音，加载失败时优雅降级为空 */

const cache = new Map<string, string>();
let libPromise: Promise<{ pinyin: (s: string, o?: unknown) => string } | null> | null = null;

async function loadLib() {
  if (!libPromise) {
    libPromise = import("pinyin-pro")
      .then((m) => m as unknown as { pinyin: (s: string, o?: unknown) => string })
      .catch(() => null);
  }
  return libPromise;
}

/** 获取单个汉字的带调拼音，如「字」->「zì」；失败返回空串 */
export async function getPinyin(ch: string): Promise<string> {
  if (cache.has(ch)) return cache.get(ch)!;
  let result = "";
  const lib = await loadLib();
  if (lib) {
    try {
      result = lib.pinyin(ch, { toneType: "symbol", type: "string" });
    } catch {
      result = "";
    }
  }
  cache.set(ch, result);
  return result;
}
