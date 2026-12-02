// 화면 스모크 테스트: node test/ui_smoke.mjs
// Playwright가 있는 곳에서만 실행됩니다(없으면 건너뜀). 이미지 등 외부 요청은 막고 화면 골격만 확인합니다.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
let chromium;
try { ({ chromium } = createRequire(import.meta.url)('playwright')); } catch {
  console.log('· playwright 없음: 화면 테스트를 건너뜁니다.');
  process.exit(0);
}

const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json' };
const server = http.createServer((req, res) => {
  const rel = decodeURIComponent(new URL(req.url, 'http://x').pathname).replace(/^\/+/, '') || 'index.html';
  const file = path.join(ROOT, rel);
  if (!file.startsWith(ROOT) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { res.writeHead(404); res.end(); return; }
  res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream' });
  fs.createReadStream(file).pipe(res);
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${server.address().port}/`;
const lib = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/library.json'), 'utf8'));
const browser = await chromium.launch();
let passed = 0;
try {
  for (const [name, opt] of [['데스크톱', { viewport: { width: 1440, height: 900 } }], ['모바일', { viewport: { width: 390, height: 664 }, isMobile: true, hasTouch: true }]]) {
    const ctx = await browser.newContext(opt);
    await ctx.route((u) => !u.href.startsWith(base), (r) => r.abort());
    const page = await ctx.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto(base);
    await page.waitForSelector('.card', { timeout: 10000 });
    assert.deepEqual(errors, [], `${name}: 스크립트 오류`);
    const cards = await page.locator('.card').count();
    assert.ok(cards > 0 && cards <= lib.items.length, `${name}: 카드 수 ${cards}`);
    const [sw, iw] = await page.evaluate(() => [document.documentElement.scrollWidth, innerWidth]);
    assert.ok(sw <= iw, `${name}: 가로 스크롤 생김 (${sw} > ${iw})`);
    if (name === '모바일') {
      const top = await page.locator('.card').first().boundingBox();
      assert.ok(top && top.y < 664, `모바일: 첫 카드가 첫 화면 밖 (y=${top && Math.round(top.y)})`);
    }
    // 검색하면 결과가 줄어든다
    await page.fill('#q', '블럭');
    const filtered = await page.locator('.card').count();
    assert.ok(filtered > 0 && filtered < cards, `${name}: 검색 결과 ${filtered}/${cards}`);
    await ctx.close();
    passed++;
    console.log('✓', name, `카드 ${cards}개 · 검색 ${filtered}개`);
  }

  // 미반영 변경: 며칠 지났는지 보이고, 오래되면 강조
  {
    const ctx = await browser.newContext({ viewport: { width: 1200, height: 800 } });
    await ctx.route((u) => !u.href.startsWith(base), (r) => r.abort());
    const id = lib.items.find((x) => !x.deleted).id;
    const at = new Date(Date.now() - 5 * 86400000).toISOString();
    await ctx.addInitScript(([id, at]) => {
      localStorage.setItem('booth-atlas:pending:v1', JSON.stringify([{ cid: 'test-1', at, op: 'edit', id, set: { favorite: true } }]));
    }, [id, at]);
    const page = await ctx.newPage();
    await page.goto(base);
    await page.waitForSelector('#syncbar:not([hidden])');
    const text = await page.textContent('#syncbar');
    assert.match(text, /변경 1건 · 가장 오래된 변경 5일 전/);
    assert.ok(await page.locator('#syncbar.stale').count(), '오래된 변경 강조 없음');
    await ctx.close();
    passed++;
    console.log('✓ 미반영 변경 경고');
  }

  // 네이버 썸네일: 큰 크기 먼저 시도 → 실패하면 원래 크기로, 둘 다 없으면 숨김(자리표시 보임)
  {
    const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
    const ctx = await browser.newContext({ viewport: { width: 1200, height: 800 } });
    await ctx.route((u) => !u.href.startsWith(base), (r) => {
      const u = r.request().url();
      if (/blogthumb\.pstatic\.net\/.+type=s\d+$/.test(u)) return r.fulfill({ status: 200, contentType: 'image/png', body: png });
      return r.fulfill({ status: 404, body: '' });
    });
    const page = await ctx.newPage();
    await page.goto(base);
    await page.waitForSelector('.card');
    await page.waitForTimeout(800);
    const naver = page.locator('img[data-orig*="blogthumb.pstatic.net"]').first();
    const info = await naver.evaluate((img) => ({ src: img.getAttribute('src'), orig: img.dataset.orig, w: img.naturalWidth, hidden: img.style.display === 'none' }));
    assert.equal(info.src, info.orig, '원래 썸네일로 되돌아가지 않음');
    assert.ok(info.w > 0 && !info.hidden, '썸네일이 보이지 않음');
    const other = await page.locator('img[data-orig]:not([data-orig*="pstatic"])').first().evaluate((img) => img.style.display);
    assert.equal(other, 'none');
    await ctx.close();
    passed++;
    console.log('✓ 이미지 고화질 시도·되돌리기');
  }
} finally {
  await browser.close();
  server.close();
}
console.log(`\n화면 테스트 ${passed}개 통과`);
