const assert = require("node:assert/strict");
const express = require("express");
const { once } = require("node:events");
const path = require("node:path");
const { chromium } = require(process.argv[2]);

const api = "http://127.0.0.1:19201";
const videos = [
  { __typename: "Video", id: "video-a", title: "Fixture video A", rating: "1002", src: "about:blank" },
  { __typename: "Video", id: "video-b", title: "Fixture video B", rating: "1000", src: "about:blank" },
];
const ranking = {
  edges: videos.map((node, index) => ({
    cursor: "fixture-cursor-" + index,
    node: { ...node, url: "about:blank", createdAt: null, updatedAt: null },
  })),
  pageInfo: { hasNextPage: false, hasPreviousPage: false, startCursor: "fixture-cursor-0", endCursor: "fixture-cursor-1" },
};
const headers = {
  "access-control-allow-origin": "*",
  "access-control-allow-methods": "GET, POST, OPTIONS",
  "access-control-allow-headers": "content-type",
};

async function main() {
  const app = express();
  app.use(express.static(path.resolve("../client/dist")));
  const server = app.listen(0, "127.0.0.1");
  let browser;
  try {
    await once(server, "listening");
    const origin = "http://127.0.0.1:" + server.address().port;
    browser = await chromium.launch({ executablePath: process.env.CHROME_EXECUTABLE || "/usr/bin/google-chrome", headless: true });
    for (const fixture of ["read-only", "unavailable", "writable"]) {
      const page = await browser.newPage();
      const unexpected = [];
      await page.route(api + "/**", async route => {
        const req = route.request();
        if (req.method() === "OPTIONS") return route.fulfill({ status: 204, headers });
        if (req.url().endsWith("/capabilities")) {
          return route.fulfill({ status: fixture === "unavailable" ? 503 : 200, headers, json: { videoWritesEnabled: fixture === "writable" } });
        }
        const query = req.postDataJSON()?.query ?? "";
        let data;
        if (/query VideosRandomQuery\b/.test(query)) data = { twoRandomVideos: { videoA: videos[0], videoB: videos[1] } };
        else if (/query VideosRankingQuery\b/.test(query)) data = { videos: ranking };
        else if (/query VideosCountQuery\b/.test(query)) data = { videoCount: videos.length };
        else unexpected.push(req.method());
        return route.fulfill({ status: 200, headers, json: { data } });
      });
      await page.goto(origin);
      await page.getByRole("heading", { name: "Video Ranking" }).waitFor();
      await page.getByRole("cell", { name: "Fixture video A" }).waitFor();
      if (fixture === "writable") {
        await page.getByRole("heading", { name: "Rate Videos" }).waitFor();
        await page.getByRole("button", { name: "Add Video" }).waitFor();
        assert.equal(await page.getByRole("button", { name: /Winner/ }).count(), 2);
        assert.equal(await page.getByRole("button", { name: /a draw/ }).count(), 1);
      } else {
        await page.getByRole("heading", { name: "Browse Videos" }).waitFor();
        const notice = page.getByRole("status").filter({ hasText: fixture === "read-only" ? /read-only/ : /cannot confirm access/ });
        await notice.waitFor();
        assert.equal(await page.getByRole("button", { name: /Winner|a draw|Add Video/ }).count(), 0);
      }
      assert.deepEqual(unexpected, []);
      console.log("Chrome verified browsing and correct write controls for " + fixture);
      await page.close();
    }
  } finally {
    if (browser) await browser.close();
    await new Promise(resolve => server.close(resolve));
  }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
