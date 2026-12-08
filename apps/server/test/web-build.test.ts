import { expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const webRoot = fileURLToPath(new URL("../../web/", import.meta.url));
const localAsset = /^\/assets\/[\w.-]+$/;

test("the production web index uses only local script and stylesheet assets", async () => {
  const outDir = await mkdtemp(join(tmpdir(), "ygg-web-build-"));
  try {
    await Bun.$`${process.execPath} run build --outDir ${outDir}`.cwd(webRoot).quiet();
    const html = await Bun.file(join(outDir, "index.html")).text();
    let scripts = 0;
    const rewriter = new HTMLRewriter()
      .on("script", {
        element(element) {
          scripts++;
          expect(element.getAttribute("src")).toMatch(localAsset);
        },
        text(text) {
          expect(text.text.trim()).toBe("");
        },
      })
      .on("link[rel~='stylesheet' i], link[rel~='modulepreload' i], link[as='script' i], link[as='style' i]", {
        element(element) {
          expect(element.getAttribute("href")).toMatch(localAsset);
        },
      });
    await rewriter.transform(new Response(html)).text();
    expect(scripts).toBeGreaterThan(0);
  } finally {
    await rm(outDir, { recursive: true, force: true });
  }
}, 30_000);
