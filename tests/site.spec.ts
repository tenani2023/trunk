import { test, expect, type Page } from '@playwright/test';

const pages = [
  '/', '/works', '/works/category/cut', '/works/category/color', '/works/long-light', '/works/bob-window', '/styles',
  '/staff', '/staff/aoi', '/staff/rin', '/staff/yuto', '/staff/kanata', '/menu', '/salon', '/reserve',
  '/journal', '/journal/bob-how-short', '/journal/bangs-straight',
];

async function noHorizontalOverflow(page: Page) {
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow, 'horizontal overflow (px)').toBeLessThanOrEqual(0);
}

test.describe('pages', () => {
  for (const path of pages) {
    test(`renders ${path} without console errors or horizontal overflow`, async ({ page }) => {
      const errors: string[] = [];
      page.on('pageerror', (e) => errors.push(e.message));
      page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
      const res = await page.goto(path);
      expect(res?.status()).toBe(200);
      await expect(page.locator('h1')).toHaveCount(1);
      await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', /noindex/);
      // デモ中は構造化データを出さない
      await expect(page.locator('script[type="application/ld+json"]')).toHaveCount(0);
      await noHorizontalOverflow(page);
      const bad = await page.$$eval('img', (imgs) => imgs.filter((i) => !i.hasAttribute('alt') || !i.getAttribute('width') || !i.getAttribute('height')).length);
      expect(bad).toBe(0);
      expect(errors).toEqual([]);
    });
  }

  test('404 page renders with links home', async ({ page }) => {
    const res = await page.goto('/this-page-does-not-exist');
    expect(res?.status()).toBe(404);
    await expect(page.getByRole('heading', { level: 1 })).toContainText('Not');
    await expect(page.getByRole('link', { name: /トップへ/ })).toBeVisible();
  });

  test('old kids category URL guides to the hairstyle index', async ({ page }) => {
    await page.goto('/works/category/kids');
    await expect(page).toHaveURL(/\/styles$/);
  });
});

test.describe('demo honesty', () => {
  test('readable demo notice on every page (strip or cover)', async ({ page }) => {
    for (const path of ['/', '/works', '/staff', '/menu']) {
      await page.goto(path);
      await expect(page.getByText(/DEMO/).first()).toBeVisible();
    }
  });

  test('style images are labelled and never show a before/after comparison', async ({ page }) => {
    await page.goto('/works/long-light');
    await expect(page.getByText('スタイルイメージ／実際の施術例ではありません')).toBeVisible();
    await expect(page.locator('[data-ba]')).toHaveCount(0);
    await expect(page.getByText(/施術前/)).toHaveCount(0);
  });
});

test.describe('reservation', () => {
  test('reserve links go to the internal guide; the guide sends nothing', async ({ page }) => {
    await page.goto('/');
    const hrefs = await page.$$eval('[data-reserve-link]', (as) => as.map((a) => (a as HTMLAnchorElement).getAttribute('href')));
    expect(hrefs.length).toBeGreaterThan(0);
    for (const h of hrefs) expect(h).toMatch(/^\/reserve(\?staff=[a-z]+)?$/);
    await page.goto('/reserve');
    await expect(page.getByText('予約窓口は準備中です')).toBeVisible();
    await expect(page.locator('input, textarea, form')).toHaveCount(0);
  });

  test('nominating a stylist carries through to the reserve guide', async ({ page }) => {
    await page.goto('/staff/aoi');
    await page.getByRole('link', { name: '水野 あおいを指名して予約' }).click();
    await expect(page).toHaveURL(/\/reserve\?staff=aoi/);
    await expect(page.getByText(/指名：水野 あおい/)).toBeVisible();
  });

  test('assistant has no nomination button', async ({ page }) => {
    await page.goto('/staff/kanata');
    await expect(page.getByRole('link', { name: /指名して予約/ })).toHaveCount(0);
  });

  test('no dead anchors (href="#") anywhere', async ({ page }) => {
    for (const path of pages) {
      await page.goto(path);
      const dead = await page.$$eval('a', (as) => as.filter((a) => a.getAttribute('href') === '#' || a.getAttribute('href') === '').length);
      expect(dead, `dead anchors on ${path}`).toBe(0);
    }
  });
});

test.describe('mobile reserve bar', () => {
  test.skip(({ viewport }) => (viewport?.width ?? 0) >= 900, 'mobile only');

  test('hidden while the cover entrance is visible, shown after it leaves, hidden at the footer', async ({ page }) => {
    await page.goto('/');
    const bar = page.locator('[data-rbar]');
    await expect(page.locator('[data-cover-cta]')).toBeVisible();
    await expect(bar).not.toHaveClass(/is-shown/);
    await page.evaluate(() => window.scrollTo(0, window.innerHeight * 1.5));
    await expect(bar).toHaveClass(/is-shown/);
    const btn = bar.getByRole('link', { name: '予約する' });
    const box = await btn.boundingBox();
    expect(box!.height).toBeGreaterThanOrEqual(44);
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    await expect(bar).not.toHaveClass(/is-shown/);
  });

  test('hidden while the full-screen menu is open', async ({ page }) => {
    await page.goto('/');
    await page.evaluate(() => window.scrollTo(0, window.innerHeight * 1.5));
    await expect(page.locator('[data-rbar]')).toHaveClass(/is-shown/);
    await page.locator('[data-menu-open]').click();
    await expect(page.locator('[data-rbar]')).not.toHaveClass(/is-shown/);
  });
});

test.describe('works index', () => {
  test('concern filter is reflected in the URL and restored on back', async ({ page }) => {
    await page.goto('/works');
    await page.getByText('悩み・担当で絞る').click();
    await page.getByRole('button', { name: 'うねり・広がり' }).click();
    await expect(page).toHaveURL(/concern=frizz/);
    const visible = await page.locator('[data-wi-grid] > li:not([hidden])').count();
    expect(visible).toBeGreaterThan(0);
    await page.locator('[data-wi-grid] > li:not([hidden]) a').first().click();
    await page.goBack();
    await expect(page).toHaveURL(/concern=frizz/);
    await expect(page.getByRole('button', { name: 'うねり・広がり' })).toHaveAttribute('aria-pressed', 'true');
  });
});

test.describe('staff', () => {
  test('top page shows all four members and links to each detail page', async ({ page }) => {
    await page.goto('/');
    for (const n of ['水野 あおい', '高橋 りん', '小林 ゆうと', '石井 かなた']) await expect(page.locator('.staff-card').filter({ hasText: n })).toBeVisible();
    await page.locator('.staff-card').filter({ hasText: '石井 かなた' }).getByRole('link').click();
    await expect(page).toHaveURL(/\/staff\/kanata/);
    await expect(page.getByRole('heading', { level: 1 })).toContainText('石井 かなた');
  });
});

test.describe('mobile menu', () => {
  test.skip(({ viewport }) => (viewport?.width ?? 0) >= 900, 'mobile only');

  test('opens, traps focus, closes with Esc and restores focus', async ({ page }) => {
    await page.goto('/staff');
    const openBtn = page.locator('[data-menu-open]');
    const box = await openBtn.boundingBox();
    expect(box!.height).toBeGreaterThanOrEqual(44);
    await openBtn.click();
    const menu = page.locator('#site-menu');
    await expect(menu).toBeVisible();
    await expect(page.locator('[data-menu-close]')).toBeFocused();
    for (let i = 0; i < 12; i++) await page.keyboard.press('Tab');
    expect(await page.evaluate(() => !!document.activeElement?.closest('#site-menu'))).toBe(true);
    await page.keyboard.press('Escape');
    await expect(menu).toBeHidden();
    await expect(openBtn).toBeFocused();
  });
});

test.describe('accessibility basics', () => {
  test('keyboard: skip link', async ({ page, browserName }) => {
    test.skip(browserName === 'webkit', 'WebKit/Safari は既定で Tab がリンクを飛ばす（Option+Tab）。プラットフォーム仕様のため Chromium のみ検証');
    await page.goto('/works');
    await page.keyboard.press('Tab');
    await expect(page.locator('.skip-link')).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(page.locator('#main')).toBeFocused();
  });

  test('reduced motion: reveal elements are visible without scrolling', async ({ browser }) => {
    const ctx = await browser.newContext({ reducedMotion: 'reduce' });
    const page = await ctx.newPage();
    await page.goto('/');
    const hidden = await page.$$eval('[data-reveal]', (els) => els.filter((e) => getComputedStyle(e).opacity !== '1').length);
    expect(hidden).toBe(0);
    await ctx.close();
  });

  test('JavaScript disabled: content and a reserve link are reachable', async ({ browser }) => {
    const ctx = await browser.newContext({ javaScriptEnabled: false });
    const page = await ctx.newPage();
    await page.goto('/');
    await expect(page.locator('h1')).toBeVisible();
    await expect(page.locator('[data-cover-cta] [data-reserve-link]')).toBeVisible();
    await ctx.close();
  });

  test('200% text zoom keeps reserve entry usable', async ({ page }) => {
    await page.goto('/');
    await page.addStyleTag({ content: 'html { font-size: 200% !important; }' });
    await page.waitForTimeout(200);
    await noHorizontalOverflow(page);
    await expect(page.locator('[data-reserve-link]:visible').first()).toBeVisible();
  });
});

test.describe('R3-F1 finish', () => {
  test('SP cover: name, hair and reserve entry on one screen; the logo never sits on the photograph', async ({ page, isMobile }) => {
    test.skip(!isMobile, 'mobile cover');
    for (const vp of [{ width: 360, height: 780 }, { width: 375, height: 667 }, { width: 390, height: 844 }, { width: 430, height: 932 }]) {
      await page.setViewportSize(vp);
      await page.goto('/');
      const photo = await page.locator('.cover__media').boundingBox();
      const logo = await page.locator('.cover__title').boundingBox();
      const cta = await page.locator('[data-cover-cta] [data-reserve-link]').boundingBox();
      expect(photo && logo && cta).toBeTruthy();
      expect(logo!.y, `logo below photo at ${vp.width}`).toBeGreaterThanOrEqual(photo!.y + photo!.height - 1);
      expect(cta!.y + cta!.height, `reserve in first view at ${vp.width}x${vp.height}`).toBeLessThanOrEqual(vp.height);
    }
  });

  test('work cards: image label stays one horizontal line; every treatment is named', async ({ page }) => {
    for (const w of [360, 375, 390, 430]) {
      await page.setViewportSize({ width: w, height: 800 });
      await page.goto('/works');
      const labels = page.locator('.wcard__sample');
      const n = await labels.count();
      expect(n).toBeGreaterThan(0);
      for (let i = 0; i < n; i++) {
        const b = await labels.nth(i).boundingBox();
        expect(b!.width).toBeGreaterThan(b!.height * 2);
        expect(b!.height).toBeLessThan(30);
      }
      await expect(page.locator('.wcard__meta', { hasText: 'ほか' })).toHaveCount(0);
    }
    await expect(page.locator('.wcard__meta').filter({ hasText: 'カット＋トリートメント' }).first()).toBeVisible();
  });

  test('labels survive 200% text zoom without breaking into a column', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 800 });
    await page.goto('/works');
    await page.addStyleTag({ content: 'html { font-size: 200% !important; }' });
    const b = await page.locator('.wcard__sample').first().boundingBox();
    expect(b!.width).toBeGreaterThan(b!.height * 2);
    await noHorizontalOverflow(page);
  });

  test('detail: headline, price, time and the consult button follow the first photo directly', async ({ page, isMobile }) => {
    test.skip(!isMobile, 'mobile order');
    await page.goto('/works/long-light');
    const photo = await page.locator('.wd__media').boundingBox();
    const cta = await page.locator('#wd-cta').boundingBox();
    await expect(page.locator('.wd__nums')).toContainText('料金の目安');
    expect(cta!.y - (photo!.y + photo!.height)).toBeLessThan(420);
    await expect(page.locator('[data-thumbs]')).toHaveCount(0); // single photo: no switcher
  });

  test('related works never repeat the current photograph', async ({ page }) => {
    for (const slug of ['long-light', 'bob-window', 'medium-profile']) {
      await page.goto(`/works/${slug}`);
      const own = await page.locator('.wd__cover img').first().getAttribute('src');
      const rel = await page.locator('.wd__related img').evaluateAll((els) => els.map((e) => e.getAttribute('src')));
      expect(rel).not.toContain(own);
    }
  });

  test('robots.txt does not block the pages whose noindex must be read', async ({ request }) => {
    const body = await (await request.get('/robots.txt')).text();
    expect(body).not.toMatch(/^Disallow:\s*\/\s*$/m);
  });

  test('the "Q." mark never splits across lines', async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 800 });
    await page.goto('/journal/bob-how-short');
    // count the rendered lines of each mark's text (a split "Q" / "." gives two line tops)
    const lines = await page.locator('.display[aria-hidden="true"]').evaluateAll((els) =>
      els.map((e) => { const r = document.createRange(); r.selectNodeContents(e); return new Set([...r.getClientRects()].map((x) => Math.round(x.top))).size; }));
    expect(lines.length).toBeGreaterThan(0);
    for (const n of lines) expect(n).toBeLessThanOrEqual(1);
  });
});

test.describe('R4 motion contract', () => {
  test('entrance never makes you wait: the reserve entrance is visible and clickable within 300 ms', async ({ page }) => {
    await page.goto('/', { waitUntil: 'commit' });
    const cta = page.locator('[data-cover-cta] [data-reserve-link]');
    await cta.waitFor({ state: 'attached' });
    await page.waitForTimeout(300);
    const op = await cta.evaluate((el) => { let o = 1; for (let e: HTMLElement | null = el as HTMLElement; e; e = e.parentElement) o *= Number(getComputedStyle(e).opacity); return o; });
    expect(op).toBeGreaterThan(0.9);
    await expect(cta).toBeEnabled();
  });

  test('no looping animations; decorative entrance ≤ 2.5 s; nothing interactive waits (top page)', async ({ page }) => {
    await page.goto('/');
    const all = await page.evaluate(() => document.getAnimations().map((a) => {
      const t = a.effect?.getComputedTiming();
      const el = (a.effect as KeyframeEffect | null)?.target as HTMLElement | null;
      const scrollLinked = !!(a.timeline && !(a.timeline instanceof DocumentTimeline));
      // entrance animations only (colour transitions of the header while it changes state are not waits)
      const isAnim = typeof CSSAnimation !== 'undefined' && a instanceof CSSAnimation;
      return { dur: Number(t?.duration ?? 0), it: t?.iterations, delay: Number(t?.delay ?? 0), scrollLinked, interactive: isAnim && !!el?.closest('a, button, [data-cover-cta]') };
    }));
    expect(all.filter((a) => a.it === Infinity)).toEqual([]);
    expect(all.filter((a) => !a.scrollLinked && a.dur + a.delay > 2500)).toEqual([]);
    expect(all.filter((a) => !a.scrollLinked && a.interactive && a.dur + a.delay > 300)).toEqual([]);
  });

  test('reduced motion: nothing animates, view transitions are off', async ({ browser }) => {
    const ctx = await browser.newContext({ reducedMotion: 'reduce' });
    const page = await ctx.newPage();
    await page.goto('/');
    const running = await page.evaluate(() => document.getAnimations().filter((a) => Number(a.effect?.getComputedTiming().duration ?? 0) > 0).length);
    expect(running).toBe(0);
    await ctx.close();
  });

  test('menu is usable immediately after opening (≤ 250 ms) and closes quickly', async ({ page, isMobile }) => {
    test.skip(!isMobile, 'SP menu');
    await page.goto('/');
    await page.locator('[data-menu-open]').click();
    await page.waitForTimeout(250);
    const op = await page.locator('[data-menu]').evaluate((el) => Number(getComputedStyle(el).opacity));
    expect(op).toBeGreaterThan(0.95);
    await expect(page.locator('[data-menu-close]')).toBeFocused();
    await page.locator('[data-menu-close]').click();
    await page.waitForTimeout(260);
    await expect(page.locator('[data-menu]')).toBeHidden();
  });

  test('reserve bar does not flicker on small scrolls at its threshold (hysteresis)', async ({ page, isMobile }) => {
    test.skip(!isMobile, 'SP bar');
    await page.goto('/');
    const ctaBottom = await page.locator('[data-cover-cta]').evaluate((el) => el.getBoundingClientRect().bottom + scrollY);
    await page.evaluate((y) => scrollTo(0, y + 40), ctaBottom);
    await page.waitForTimeout(300);
    await expect(page.locator('.rbar')).toHaveClass(/is-shown/);
    const states: boolean[] = [];
    for (const dy of [-12, 12, -16, 16, -10]) {
      await page.evaluate((d) => scrollBy(0, d), dy);
      await page.waitForTimeout(120);
      states.push(await page.locator('.rbar').evaluate((el) => el.classList.contains('is-shown')));
    }
    expect(states.every(Boolean)).toBe(true);
  });
});

test.describe('R4 robustness', () => {
  test('if the reveal script never runs, content is not left invisible (3 s failsafe)', async ({ page }) => {
    // simulate the reveal module failing: it throws before doing anything (scripts are inlined by Astro)
    await page.route((u) => u.pathname === '/', async (route) => {
      const res = await route.fetch();
      const body = (await res.text()).replace(/document\.documentElement\.classList\.add\(`reveal-ready`\)/, '(()=>{throw new Error("simulated")})()');
      await route.fulfill({ response: res, body });
    });
    await page.goto('/');
    await page.waitForTimeout(3300);
    await expect(page.locator('html')).toHaveClass(/reveal-off/);
    const op = await page.locator('[data-reveal]').nth(3).evaluate((el) => Number(getComputedStyle(el).opacity));
    expect(op).toBe(1);
  });
});
