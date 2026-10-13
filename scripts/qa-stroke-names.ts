/**
 * QA：校验内置笔顺数据中的笔画名称（对照常见字标准名称表）。
 * 用法：npm run qa:names
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { strokeName } from "../src/lib/strokeNames";

const dataPath = join(process.cwd(), "src-tauri/resources/hanzi-data.json");
const data = JSON.parse(readFileSync(dataPath, "utf8")) as Record<
  string,
  { s: string[]; m: [number, number][][]; n?: string[] }
>;

// 常见字标准笔画名称（GB13000.1 / 现代汉语通用字笔顺规范）
const EXPECT: Record<string, string[]> = {
  一: ["横"], 二: ["横", "横"], 十: ["横", "竖"], 人: ["撇", "捺"], 大: ["横", "撇", "捺"],
  小: ["竖钩", "撇", "点"], 口: ["竖", "横折", "横"], 日: ["竖", "横折", "横", "横"],
  月: ["撇", "横折钩", "横", "横"], 中: ["竖", "横折", "横", "竖"], 水: ["竖钩", "横撇", "撇", "捺"],
  火: ["点", "撇", "撇", "捺"], 心: ["点", "卧钩", "点", "点"], 女: ["撇点", "撇", "横"],
  也: ["横折钩", "竖", "竖弯钩"], 七: ["横", "竖弯钩"], 儿: ["撇", "竖弯钩"], 了: ["横撇", "竖钩"],
  手: ["撇", "横", "横", "竖钩"], 我: ["撇", "横", "竖钩", "提", "斜钩", "撇", "点"],
  车: ["横", "撇折", "横", "竖"], 木: ["横", "竖", "撇", "捺"], 山: ["竖", "竖折", "竖"],
  土: ["横", "竖", "横"], 王: ["横", "横", "竖", "横"], 田: ["竖", "横折", "横", "竖", "横"],
  目: ["竖", "横折", "横", "横", "横"], 白: ["撇", "竖", "横折", "横", "横"],
  生: ["撇", "横", "横", "竖", "横"], 长: ["撇", "横", "竖提", "捺"], 文: ["点", "横", "撇", "捺"],
  方: ["点", "横", "横折钩", "撇"], 天: ["横", "横", "撇", "捺"], 立: ["点", "横", "点", "撇", "横"],
  六: ["点", "横", "撇", "点"], 八: ["撇", "捺"], 九: ["撇", "横折弯钩"], 力: ["横折钩", "撇"],
  又: ["横撇", "捺"], 子: ["横撇", "竖钩", "横"], 马: ["横折", "竖折折钩", "横"],
  鸟: ["撇", "横折钩", "点", "竖折折钩", "横"], 车: ["横", "撇折", "横", "竖"],
  你: ["撇", "竖", "撇", "横撇", "竖钩", "撇", "点"], 好: ["撇点", "撇", "横", "横撇", "竖钩", "横"],
  字: ["点", "点", "横钩", "横撇", "竖钩", "横"], 帖: ["竖", "横折钩", "竖", "竖", "横", "竖", "横折", "横"],
};

let total = 0;
let hit = 0;
let hitHeur = 0;
const miss: string[] = [];
let hasNames = 0;
let totalChars = 0;

for (const [ch, d] of Object.entries(data)) {
  totalChars++;
  if (d.n && d.n.length === d.s.length) hasNames++;
}

for (const [ch, expected] of Object.entries(EXPECT)) {
  const d = data[ch];
  if (!d || !d.n) {
    miss.push(`${ch}: 数据缺失`);
    continue;
  }
  const heur = d.m.map((m) => strokeName(m));
  for (let i = 0; i < Math.max(expected.length, d.n.length); i++) {
    total++;
    if (expected[i] === d.n[i]) hit++;
    else miss.push(`${ch}#${i + 1}: 期望「${expected[i] ?? "-"}」实际「${d.n[i] ?? "-"}」`);
    if (expected[i] === heur[i]) hitHeur++;
  }
}
console.log(`覆盖：${hasNames}/${totalChars} 字有名称`);
console.log(`最终准确率: ${hit}/${total} = ${((hit / total) * 100).toFixed(1)}%`);
console.log(`（纯启发式对比: ${((hitHeur / total) * 100).toFixed(1)}%）`);
if (miss.length) console.log(miss.join("\n"));
if (hit < total) process.exit(1);
