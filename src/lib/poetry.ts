/**
 * 内置诗词数据：诗经 / 楚辞 / 唐诗三百首 / 宋词三百首
 *
 * 数据来源：chinese-poetry（https://github.com/chinese-poetry/chinese-poetry）
 * 原始文件位于 src/lib/poetry/*.json，仅在首次打开「选择诗词」时按需加载（动态 import 分包）。
 */

/** 统一的诗词条目 */
export interface Poem {
  /** 标题（词取词牌名） */
  title: string;
  /** 作者（诗经无作者，为空串） */
  author: string;
  /** 出处（如「国风·周南」，无则空串） */
  source: string;
  /** 所属文集 */
  book: string;
  /** 正文各句 */
  content: string[];
}

/** 原始数据结构（各文集字段不同，加载时归一化） */
interface RawTangshi {
  title: string;
  author: string;
  paragraphs: string[];
}
interface RawSongci {
  rhythmic: string;
  author: string;
  paragraphs: string[];
}
interface RawShijing {
  title: string;
  chapter: string;
  section: string;
  content: string[];
}
interface RawChuci {
  title: string;
  section: string;
  author: string;
  content: string[];
}

let cache: Poem[] | null = null;

/** 加载并归一化全部内置诗词（结果缓存，重复打开对话框不再解析） */
export async function loadPoems(): Promise<Poem[]> {
  if (cache) return cache;
  const [tangshi, songci, shijing, chuci] = await Promise.all([
    import("./poetry/tangshi.json?raw"),
    import("./poetry/songci.json?raw"),
    import("./poetry/shijing.json?raw"),
    import("./poetry/chuci.json?raw"),
  ]);

  const list: Poem[] = [];

  for (const r of JSON.parse(tangshi.default) as RawTangshi[]) {
    if (r?.paragraphs?.length) {
      list.push({ title: r.title, author: r.author ?? "", source: "", book: "唐诗三百首", content: r.paragraphs });
    }
  }
  for (const r of JSON.parse(songci.default) as RawSongci[]) {
    if (r?.paragraphs?.length) {
      list.push({ title: r.rhythmic, author: r.author ?? "", source: "", book: "宋词三百首", content: r.paragraphs });
    }
  }
  for (const r of JSON.parse(shijing.default) as RawShijing[]) {
    if (r?.content?.length) {
      const src = [r.chapter, r.section].filter(Boolean).join("·");
      list.push({ title: r.title, author: "", source: src, book: "诗经", content: r.content });
    }
  }
  for (const r of JSON.parse(chuci.default) as RawChuci[]) {
    if (r?.content?.length) {
      list.push({ title: r.title, author: r.author ?? "", source: r.section ?? "", book: "楚辞", content: r.content });
    }
  }

  cache = list;
  return list;
}

/** 诗词正文中汉字的个数（用于卡片上的字数提示） */
export function hanziCount(p: Poem): number {
  let n = 0;
  for (const ch of p.content.join("")) {
    if (/\p{Script=Han}/u.test(ch)) n++;
  }
  return n;
}

/**
 * 按关键字搜索：以标题匹配为主，同时兼顾作者 / 出处 / 文集；
 * 多个空格分隔的关键字之间为「且」关系。空关键字返回全部（保持原始顺序）。
 */
export function searchPoems(poems: Poem[], query: string): Poem[] {
  const q = query.trim().toLowerCase();
  if (!q) return poems;
  const terms = q.split(/\s+/).filter(Boolean);
  const hit: { poem: Poem; score: number }[] = [];
  for (const p of poems) {
    const title = p.title.toLowerCase();
    const hay = `${title} ${p.author} ${p.source} ${p.book}`.toLowerCase();
    if (!terms.every((t) => hay.includes(t))) continue;
    let score = 0;
    if (title === q) score += 100;
    else if (title.startsWith(q)) score += 60;
    else if (title.includes(q)) score += 40;
    if (p.author.toLowerCase().includes(q)) score += 10;
    hit.push({ poem: p, score });
  }
  // 同分保持原始顺序（Array#sort 稳定）
  return hit.sort((a, b) => b.score - a.score).map((x) => x.poem);
}
