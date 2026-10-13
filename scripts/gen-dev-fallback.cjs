/**
 * 从完整内置数据中抽取常用字，生成浏览器预览用的精简数据
 * （Tauri 环境走 Rust 读取完整数据，此文件仅用于 `npm run dev` 浏览器调试）。
 *
 * 用法：node scripts/gen-dev-fallback.cjs
 */
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const src = path.join(root, "src-tauri/resources/hanzi-data.json");
const out = path.join(root, "src/lib/dev-fallback.json");

const CHARS =
  "一二三十人大小口日月中山水火山心女也七儿了手我车木土王田目白生文方天立六八九力又子马鸟你好字帖春夏秋冬明学问书".split(
    "",
  );

const data = JSON.parse(fs.readFileSync(src, "utf8"));
const picked = {};
for (const ch of CHARS) {
  if (data[ch] && data[ch].n) picked[ch] = data[ch];
}
fs.writeFileSync(out, JSON.stringify(picked), "utf8");
console.log(`已生成 ${Object.keys(picked).length} 字的开发预览数据 → ${path.relative(root, out)}`);
