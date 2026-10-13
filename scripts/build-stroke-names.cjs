/**
 * 构建脚本：为内置笔顺数据补充「笔画名称」。
 *
 * 数据来源：cnchar / cnchar-order（MIT，中文汉字工具库，笔画名称标注覆盖 2 万+ 汉字）。
 * 做法：
 *   1. 读取 src-tauri/resources/hanzi-data.json（hanzi-writer-data：笔画轮廓 + 中线）；
 *   2. 用 cnchar 取每个字的逐笔名称；
 *   3. cnchar 中记号相同的歧义笔画（如 横撇/横钩、卧钩/斜钩）用几何特征二次裁决
 *      （复用 src/lib/strokeNames.ts 的 resolveStrokeName）；
 *   4. 结果写回 hanzi-data.json 的 `n` 字段。
 *
 * 用法：node scripts/build-stroke-names.cjs
 */
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const dataPath = path.join(root, "src-tauri/resources/hanzi-data.json");
const tmpDir = path.join(root, ".tmp");

// 1) 把 TS 版几何消歧逻辑打包为 CJS 供本脚本调用
fs.mkdirSync(tmpDir, { recursive: true });
const bundleOut = path.join(tmpDir, "strokeNames.cjs");
require("esbuild").buildSync({
  entryPoints: [path.join(root, "src/lib/strokeNames.ts")],
  bundle: true,
  platform: "node",
  format: "cjs",
  outfile: bundleOut,
});
const { resolveStrokeName, strokeName } = require(bundleOut);

// 2) cnchar + cnchar-order
const cnchar = require("cnchar");
const cncharOrder = require("cnchar-order");
cnchar.use(cncharOrder);

// 3) 逐字生成名称
const data = JSON.parse(fs.readFileSync(dataPath, "utf8"));
const chars = Object.keys(data);
let ok = 0;
let noData = 0;
let mismatch = 0;
const problems = [];

for (const ch of chars) {
  const medians = data[ch].m;
  let raw = null;
  try {
    raw = cnchar.stroke(ch, "order", "name");
  } catch {
    raw = null;
  }
  const names = raw ? (Array.isArray(raw[0]) ? raw[0] : raw) : null;
  if (names && names.length === data[ch].s.length) {
    data[ch].n = names.map((n, i) => resolveStrokeName(medians[i] || [], String(n)));
    ok++;
  } else {
    // 生僻字：cnchar 无细分数据 → 回退几何启发式
    data[ch].n = data[ch].m.map((m) => strokeName(m));
    if (!names) noData++;
    else mismatch++;
  }
}

fs.writeFileSync(dataPath, JSON.stringify(data), "utf8");
console.log(`完成：${ok} 字已写入名称，${noData} 字无 cnchar 数据，${mismatch} 字笔数不一致`);
if (problems.length) console.log(problems.slice(0, 20).join("\n"));
