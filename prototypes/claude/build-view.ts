// 把 atlas.json 嵌进 view.html，输出一个能直接打开或发布的页面。
// 用法：bun build-view.ts [输出路径]（默认写到同目录的 studio.html）
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const dir = import.meta.dir;
const out = process.argv[2] ?? join(dir, "studio.html");
const json = readFileSync(join(dir, "atlas.json"), "utf8").replace(/</g, "\\u003c");
const html = readFileSync(join(dir, "view.html"), "utf8").replace("/*ATLAS*/", () => json);
writeFileSync(out, html);
console.log(`wrote ${out}`);
