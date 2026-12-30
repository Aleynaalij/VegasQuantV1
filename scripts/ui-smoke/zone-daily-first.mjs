// The Zone's daily layer (Mike/Elo design contract, Dec 28), on the burgundy presentation.
// Needs a dev server with VQ_BURGUNDY_PREVIEW=1 and VQ_DESIGN_FIXTURES=1, and the synthetic stub.
//  1. /community as a member: header with Daily Cards and neutral Research Spotlight (no certified line);
//     no Trivia or This or That without data; composer before the feed filters; no pinned strip
//     repeating the Daily Cards; the sheet opens, traps focus, closes with Escape and the close
//     button and returns focus to its trigger. As a guest: no Daily Cards, no daily cards.
//  2. /design-preview/zone: fixture pick, trivia and poll states, failed saves and empty data.
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
mkdirSync("artifacts/ui-smoke", { recursive: true });

const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || "playwright");
const base = process.env.UI_SMOKE_URL || "http://127.0.0.1:3100";
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_PATH || process.env.PLAYWRIGHT_EXECUTABLE,
  headless: true,
  args: ["--no-sandbox", "--disable-dev-shm-usage"],
});
const signIn = () => {
  sessionStorage.setItem("vq-prompt-shown", "fixture");
  localStorage.setItem("sb-127-auth-token", JSON.stringify({
    access_token: "smoke", refresh_token: "smoke", token_type: "bearer", expires_in: 86400,
    expires_at: Math.floor(Date.now() / 1000) + 86400,
    user: { id: "00000000-0000-0000-0000-000000000001", aud: "authenticated", role: "authenticated",
      app_metadata: {}, user_metadata: { vq_welcome_version: 1 } },
  }));
};

async function open(width, path, member, configure, fixedTime) {
  const phone = width < 600;
  const ctx = await browser.newContext({
    viewport: { width, height: phone ? 860 : 1000 },
    isMobile: phone,
    hasTouch: phone,
    reducedMotion: "reduce",
  });
  await ctx.addInitScript(member ? signIn : () => sessionStorage.setItem("vq-prompt-shown", "fixture"));
  await ctx.route("**/*", (route) => {
    const url = new URL(route.request().url());
    return url.origin === new URL(base).origin || url.hostname === "127.0.0.1" ? route.continue() : route.abort();
  });
  if (configure) await configure(ctx);
  const page = await ctx.newPage();
  if (fixedTime) await page.clock.setFixedTime(new Date(fixedTime));
  const res = await page.goto(new URL(path, base).href, { waitUntil: "domcontentloaded", timeout: 180000 });
  assert.equal(res?.status(), 200, `${path} @${width}`);
  return { ctx, page };
}
const overflow = (page) => page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1);
async function assertDirectGambly(card){
  const link=card.getByRole("link",{name:"Open Gambly (no prefill)",exact:true});
  await link.waitFor();assert.equal(await card.getByRole("link").count(),1);
  assert.equal(await link.getAttribute("href"),"https://gambly.com/");
  assert.equal(await link.getAttribute("target"),"_blank");
  assert.equal(await link.getAttribute("rel"),"noopener noreferrer");
  assert.equal(await card.getByRole("button",{name:/Open with Gambly|Gambly unavailable for this line/}).count(),0);
  return link;
}
async function checkLineFooter(card,measuredWidth,disabled){
  const bounds=await card.evaluate(el=>{
    const rect=node=>{const r=node.getBoundingClientRect();return {left:r.left,right:r.right,top:r.top,bottom:r.bottom,width:r.width,height:r.height}};
    const foot=el.querySelector(".zd-bet-foot"),meta=foot.querySelector(".zd-meta"),wrap=foot.querySelector(".ticket-destinations"),button=wrap.querySelector("button,a.zd-gambly-direct");
    const range=document.createRange();range.selectNodeContents(meta);
    return {card:rect(el),foot:rect(foot),meta:rect(meta),wrap:rect(wrap),button:rect(button),viewport:innerWidth,textRects:[...range.getClientRects()].map(r=>({left:r.left,right:r.right,top:r.top,bottom:r.bottom})),lineHeight:parseFloat(getComputedStyle(meta).lineHeight)};
  });
  const within=(inner,outer)=>inner.left>=outer.left-1&&inner.right<=outer.right+1&&inner.top>=outer.top-1&&inner.bottom<=outer.bottom+1;
  assert.ok(within(bounds.foot,bounds.card)&&within(bounds.meta,bounds.foot)&&within(bounds.wrap,bounds.foot)&&within(bounds.button,bounds.wrap),`Line of Day @${measuredWidth}: all footer children inside card ${JSON.stringify(bounds)}`);
  assert.ok(bounds.button.right<=bounds.viewport+1&&bounds.button.left>=0&&bounds.button.height>=34);
  assert.ok(bounds.textRects.every(r=>within(r,bounds.meta)),`Line of Day @${measuredWidth}: entire reviewed timestamp inside metadata column`);
  if(measuredWidth<=600){assert.ok(bounds.meta.width>=bounds.foot.width-2&&bounds.button.top>=bounds.meta.bottom+3,`Line of Day @${measuredWidth}: review timestamp gets full row above CTA`);assert.ok(bounds.meta.height<=bounds.lineHeight*3+1,`Line of Day @${measuredWidth}: timestamp not squeezed into narrow column`)}
  if(disabled==="direct"){await assertDirectGambly(card)}else{
    assert.equal(await card.getByRole("button",{name:/Open with Gambly|Gambly unavailable for this line/}).isDisabled(),disabled);
    assert.equal(await card.getByRole("link").count(),0);
  }
}

async function assertZoneFooter(page,who){
  const footer=page.locator("main > footer.vq-footer");await footer.waitFor();
  assert.equal(await footer.getByRole("navigation",{name:"Help and legal"}).getByRole("link").count(),7);
  await page.evaluate(()=>window.scrollTo(0,document.documentElement.scrollHeight));
  const b=await page.evaluate(()=>{const feed=document.querySelector(".zone2-experience"),footer=document.querySelector("main > footer.vq-footer"),main=document.querySelector("main"),small=footer.querySelector("small"),nav=document.querySelector(".mobile-nav");const f=feed.getBoundingClientRect(),r=footer.getBoundingClientRect(),c=small.getBoundingClientRect(),n=nav.getBoundingClientRect();return {top:r.top-f.bottom,bottomPad:parseFloat(getComputedStyle(footer).paddingBottom),mainPad:parseFloat(getComputedStyle(main).paddingBottom),navVisible:getComputedStyle(nav).display!=="none",clearance:n.top-c.bottom,scrolls:document.documentElement.scrollHeight>innerHeight+5}});
  assert.ok(b.top>=-1&&b.top<=24&&b.bottomPad<=12,`${who}: compact footer above/below (${JSON.stringify(b)})`);
  if(b.navVisible&&b.scrolls)assert.ok(b.clearance>=-1&&b.clearance<=32,`${who}: copyright clears fixed nav once (${JSON.stringify(b)})`);
  if(!b.navVisible)assert.ok(b.mainPad<=16,`${who}: no desktop bottom reserve`);
  assert.equal(await overflow(page),false,`${who}: footer no overflow`);
}
const deskLinks = [["NFL", "/nfl"], ["NBA", "/nba"], ["NHL", "/nhl"], ["NCAAB", "/ncaab"],
  ["Soccer", "/soccer"], ["UFC", "/ufc"], ["Boxing", "/boxing"]];
// Daily Cards holds only today's cards (Mike, Dec 29): no desk links, and every
// section is a plain sport label with at least one card (NHL may hold just the builder).
async function assertDeskLinks(sheet, who) {
  assert.equal(await sheet.locator("h3 a, .zd-desk-link").count(), 0, `${who}: no desk links in Daily Cards`);
  for (const section of await sheet.locator(".zd-sheet-body section").all()) {
    const label = await section.locator("h3").innerText();
    const items = await section.locator("li, .zd-desk-shortcut").count();
    assert.ok(items > 0, `${who}: ${label} section has a card`);
  }
  assert.equal(await sheet.locator(".zd-sheet-body").evaluate(el => el.scrollWidth > el.clientWidth + 1), false,
    `${who}: no drawer horizontal overflow`);
}


async function mockPostVotes(ctx) {
  await ctx.route("**/rest/v1/rpc/community_vote_states*", async route => {
    if (route.request().method() !== "POST") return route.fallback();
    const body = route.request().postDataJSON();
    const ids = Array.isArray(body?.p_posts) ? body.p_posts : [];
    return route.fulfill({ status: 200, headers: { "access-control-allow-origin": "*" },
      json: ids.map(post_id => ({ post_id, up: 12346, down: 1, score: 12345, mine: null })) });
  });
}
async function assertSportsDesk(page, who, navigate = false) {
  const header = page.locator(".topbar");
  const menu = header.getByRole("button", { name: "Sports Desk", exact: true });
  const brand = header.locator(".mobile-brand:visible");
  const bell = header.locator(".update-bell");
  const account = header.locator(".top-profile");
  await menu.scrollIntoViewIfNeeded();
  const controls = [menu, brand, bell, account];
  await Promise.all(controls.map(c => c.waitFor()));
  const boxes = await Promise.all(controls.map(c => c.boundingBox()));
  const width = page.viewportSize().width;
  assert.ok(boxes.every(b => b && b.x >= -1 && b.x + b.width <= width + 1 && b.width >= 24 && b.height >= 24),
    `${who}: Sports Desk, brand, bell and account in viewport (${JSON.stringify(boxes)})`);
  assert.ok(boxes[0].x + boxes[0].width <= boxes[1].x + 1 && boxes[1].x + boxes[1].width <= boxes[2].x + 1 && boxes[2].x + boxes[2].width <= boxes[3].x + 1,
    `${who}: Sports Desk and header controls do not collide`);
  for (const control of controls)
    assert.ok(await control.evaluate(el => {
      const b=el.getBoundingClientRect();
      return el.contains(document.elementFromPoint(b.x+b.width/2,b.y+b.height/2));
    }), `${who}: header control unobstructed`);
  assert.equal(await page.locator(".sdm-dialog nav a").count(), 0, `${who}: closed global menu has no hidden links`);
  const priorOverflow = await page.evaluate(() => getComputedStyle(document.documentElement).overflow);
  await menu.click();
  const sheet = page.getByRole("dialog", { name: "Sports Desk" });
  await sheet.waitFor();
  await sheet.locator('nav a[href="/nhl"]').waitFor({ timeout: 60000 }); // existing Frank hold may be pending
  assert.equal(await sheet.locator("nav a").count(), deskLinks.length);
  for (const [, href] of deskLinks) {
    const link = sheet.locator(`nav a[href="${href}"]`);
    assert.equal(await link.count(), 1, `${who}: one global destination ${href}`);
    assert.ok((await link.boundingBox()).height >= 44, `${who}: reachable global destination ${href}`);
  }
  assert.ok(await sheet.evaluate(d => d.matches(":modal") && getComputedStyle(document.documentElement).overflow === "hidden"),
    `${who}: native modal and scroll lock`);
  await brand.evaluate(el => el.focus());
  assert.ok(await sheet.evaluate(d => d.contains(document.activeElement)), `${who}: background header inert`);
  const close = sheet.getByRole("button", { name: "Close Sports Desk" });
  const last = sheet.locator("nav a").last();
  await last.focus();
  await page.keyboard.press("Tab");
  assert.ok(await close.evaluate(el => el === document.activeElement), `${who}: Tab wraps`);
  await page.keyboard.press("Shift+Tab");
  assert.ok(await last.evaluate(el => el === document.activeElement), `${who}: reverse Tab wraps`);
  await page.keyboard.press("Escape");
  await sheet.waitFor({ state: "hidden" });
  // Native Escape hides the dialog immediately; the queued close event then
  // commits React open=false and unmounts the panel. Wait for that exact DOM
  // contract, not a fixed delay or merely the browser's hidden role.
  await page.locator(".sdm-dialog .sdm-panel").waitFor({state:"detached"});
  assert.equal(await menu.getAttribute("aria-expanded"), "false", `${who}: close committed`);
  assert.ok(await menu.evaluate(el => el === document.activeElement), `${who}: focus restored`);
  assert.equal(await page.evaluate(() => getComputedStyle(document.documentElement).overflow), priorOverflow, `${who}: scroll lock released`);
  assert.equal(await page.locator(".sdm-dialog nav a").count(), 0, `${who}: closed again, no hidden links`);
  if (navigate) {
    await menu.click();
    await sheet.locator('nav a[href="/nba"]').click();
    await page.waitForURL(url => url.pathname === "/nba", { timeout: 60000 });
    await page.locator("#main-content").waitFor({ timeout: 60000 });
    await page.goBack({ waitUntil: "domcontentloaded", timeout: 60000 });
    await menu.waitFor({ timeout: 60000 });
    await sheet.waitFor({ state: "hidden" });
    await page.locator(".sdm-dialog .sdm-panel").waitFor({state:"detached"});
    assert.equal(await menu.getAttribute("aria-expanded"),"false",`${who}: navigation returns closed menu`);
    assert.equal(await page.locator(".sdm-dialog nav a").count(),0,`${who}: navigation leaves no hidden links`);
  }
}

async function assertPostActions(page, who) {
  const post = page.locator(".zone-post").first();
  await post.getByRole("group", { name: "Post score 12345", exact: true }).waitFor({ timeout: 60000 });
  // summary has the default button role. Use its DOM selector for reliable geometry.
  const summary = post.locator(".zone-more > summary");
  await summary.scrollIntoViewIfNeeded();
  const closed = await post.evaluate(el => {
    const outer = el.getBoundingClientRect();
    const controls = [...el.querySelectorAll(".zone-actions > button, .zone-actions > .reaction-picker > button, .zone-actions > .zone-more > summary, .zone-actions > .zone-vote > button")]
      .filter(c => c.getClientRects().length);
    const r = controls.map(c => c.getBoundingClientRect());
    return { count: r.length, bounds: r.every(c => c.left >= outer.left - 1 && c.right <= outer.right + 1 && c.width >= 24 && c.height >= 24),
      noOverlap: r.every((a, i) => r.every((b, j) => i === j ||
        Math.min(a.right, b.right) - Math.max(a.left, b.left) <= 1 ||
        Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) <= 1)) };
  });
  assert.ok(closed.count >= 6 && closed.bounds && closed.noOverlap, `${who}: actual vote/action controls stay in post (${JSON.stringify(closed)})`);
  assert.ok(await summary.evaluate(el => {
    const r = el.getBoundingClientRect();
    return el.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2));
  }), `${who}: post options hit is unobstructed`);
  await summary.click();
  await post.locator(".zone-more[open]").waitFor();
  const block = post.getByRole("button", { name: "Block member", exact: true });
  await block.waitFor();
  assert.ok(await block.evaluate(el => {
    const outer = el.closest(".zone-post").getBoundingClientRect(), r = el.getBoundingClientRect();
    return r.left >= outer.left - 1 && r.right <= outer.right + 1;
  }), `${who}: open options remain inside post`);
  await summary.click();
  await post.locator(".zone-more[open]").waitFor({ state: "hidden" });
  assert.equal(await overflow(page), false, `${who}: post options do not widen page`);
}

try {
  // Dedicated 360px regression: existing 390/430/1440 full journeys below stay intact.
  {
    const { ctx, page } = await open(360, "/community", true, mockPostVotes);
    try {
      await assertSportsDesk(page, "/community member @360");
      await assertPostActions(page, "/community member @360");
    } finally { await ctx.close(); }
  }
  for (const width of [390, 430, 1440]) {
    // 1a. Member, live Zone, nothing bound.
    {
      const { ctx, page } = await open(width, "/community", true, mockPostVotes);
      const who = `/community member @${width}`;
      const trigger = page.getByRole("button", { name: /Daily Cards/ });
      await trigger.waitFor({ timeout: 60000 });
      await page.locator(".zone-composer").waitFor();
      const bet = page.locator(".zd-bet");
      assert.equal(await bet.count(), 1, `${who}: research spotlight`);
      await bet.getByText("No line published yet today.",{exact:true}).waitFor({timeout:60000});
      assert.match(await bet.innerText(), /Line of the Day[\s\S]*No line published yet today/i);
      assert.doesNotMatch(await bet.innerText(),/No current favorite|Reviewed .*certified|Current quotes not independently/i);
      assert.equal(await bet.getByRole("link").count(),0);assert.equal(await bet.getByRole("button",{name:/Open with Gambly/}).count(),0);
      assert.equal(await bet.locator(".zd-price,.zd-verified").count(), 0, `${who}: no current pick or price`);
      assert.equal(await page.locator(".zd-trivia, .zd-tot").count(), 0, `${who}: no trivia or poll without data`);
      assert.equal(await page.locator(".zone-sheet-pins").count(), 0, `${who}: no pinned strip repeating Daily Cards`);
      // Follow and other members' profile links left The Zone (Mike, Dec 28).
      await page.locator(".zone-post").first().waitFor();
      assert.equal(await page.getByRole("button", { name: /^Follow(ing)?$/ }).count(), 0, `${who}: no Follow`);
      assert.equal(await page.locator(".zone-tabs").getByRole("button", { name: "Following" }).count(), 0, `${who}: no Following tab`);
      assert.equal(await page.locator("a.zone-author").count(), 0, `${who}: no links to other members' profiles`);
      const order = await page.evaluate(() => {
        const y = (s) => document.querySelector(s)?.getBoundingClientRect().top ?? -1;
        return [y(".zd-head"), y(".zd-bet"), y(".zone-composer"), y(".zd-feed-label"), y(".zone-post")];
      });
      if (width < 1100) {
        assert.ok(order.every((v, i) => v >= 0 && (i === 0 || v > order[i - 1])), `${who}: header, bet, composer, feed label, posts (${order})`);
      } else {
        // Desktop (Mike's mockup, Dec 29): the feed on the left, the daily cards beside it.
        const side = await page.evaluate(() => {
          const r = (s) => document.querySelector(s)?.getBoundingClientRect();
          return { bet: r(".zd-bet")?.left ?? -1, feedRight: r(".zone-composer")?.right ?? -1 };
        });
        assert.ok(order[1] > order[0] && Math.abs(order[1] - order[2]) < 2 && order[3] > order[2] && order[4] > order[3], `${who}: header, then composer beside the bet, feed label, posts (${order})`);
        assert.ok(side.bet > side.feedRight, `${who}: daily cards right of the feed ${JSON.stringify(side)}`);
      }
      // Mike, Dec 28: ONLY community discussion, no categories or filters.
      assert.equal(await page.locator(".zone-tabs, .zone-sports, .zx-top").count(), 0, `${who}: no feed categories or sport filters`);
      assert.match(await page.locator(".zd-feed-label").innerText(), /The Feed · Community discussion/i);
      // Owner's live iPhone regression: the actual portal must be below the shell header,
      // before Line of the Day, and leave the visible brand, bell and account independently usable.
      const header = page.locator(".topbar");
      // The burgundy glass header renders the mobile-brand link at every width.
      const brand = header.locator(".mobile-brand:visible");
      const bell = header.locator(".update-bell");
      const account = header.locator(".top-profile");
      await Promise.all([brand.waitFor(), bell.waitFor(), account.waitFor()]);
      assert.equal(await brand.count(), 1, `${who}: visible header wordmark`);
      assert.equal(await brand.getAttribute("href"), "/", `${who}: brand links Home`);
      assert.match(await brand.innerText(), /VEGAS QUANT/i);
      assert.ok(await brand.evaluate(el => {
        const r = el.getBoundingClientRect();
        const hit = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
        return r.width > 0 && r.height > 0 && el.contains(hit);
      }), `${who}: brand has unobstructed hit target`);
      const [headBox, brandBox, bellBox, acctBox, buttonBox, betBox] = await Promise.all(
        [header, brand, bell, account, trigger, bet].map(el => el.boundingBox()));
      assert.equal(await trigger.count(), 1, `${who}: one Daily Cards button`);
      if (width < 1100) {
        assert.ok(buttonBox.y >= headBox.y + headBox.height - 1, `${who}: Daily Cards below shell header`);
        const titleBox=await page.locator(".zd-head .zd-eyebrow").boundingBox();
        assert.ok(titleBox&&Math.min(titleBox.y+titleBox.height,buttonBox.y+buttonBox.height)>Math.max(titleBox.y,buttonBox.y)&&titleBox.x+titleBox.width<=buttonBox.x+1, `${who}: Daily Cards inline with Zone title`);
        assert.ok(buttonBox.y + buttonBox.height <= betBox.y + 1 && buttonBox.height >= 44, `${who}: reachable Daily Cards above Line of the Day`);
      } else {
        // Quantum Zone desktop mockup (Mike, Dec 30): "Daily Cards [n]" sits in the header, after the
        // wordmark and before the bell.
        assert.ok(buttonBox.y >= headBox.y - 1 && buttonBox.y + buttonBox.height <= headBox.y + headBox.height + 1, `${who}: Daily Cards in the shell header`);
        assert.ok(brandBox.x + brandBox.width <= buttonBox.x + 1 && buttonBox.x + buttonBox.width <= bellBox.x + 1, `${who}: Daily Cards between wordmark and bell`);
      }
      for (const [name, box] of [["brand", brandBox], ["bell", bellBox], ["account", acctBox], ["Daily Cards", buttonBox]]) {
        assert.ok(box.x >= -1 && box.x + box.width <= width + 1, `${who}: ${name} not clipped`);
      }
      assert.ok(brandBox.x + brandBox.width <= bellBox.x + 1, `${who}: brand does not collide with bell`);
      assert.ok(bellBox.x + bellBox.width <= acctBox.x + 1, `${who}: bell does not collide with account`);
      for (const control of [bell, account, trigger]) {
        assert.ok(await control.evaluate(el => {
          const r = el.getBoundingClientRect();
          const hit = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
          return r.width >= 36 && r.height >= 36 && el.contains(hit);
        }), `${who}: control has a visible, unobstructed hit target`);
      }
      assert.equal(await overflow(page), false, `${who}: header does not cause overflow`);
      await page.screenshot({ path: `artifacts/ui-smoke/zone-daily-header-${width}.png` });
      // Daily Cards sheet: open, focus inside, Escape closes, focus returns; the close button too.
      // Mike, Dec 29: opening Daily Cards must not change the page's layout underneath.
      const layout = () => page.evaluate(() => JSON.stringify([scrollY, document.documentElement.scrollHeight,
        ...[".zd-head", ".zd-bet", ".zone-composer", ".zd-feed-label"].map((s) => {
          const r = document.querySelector(s)?.getBoundingClientRect();
          return r ? [Math.round(r.x), Math.round(r.y), Math.round(r.width), Math.round(r.height)] : null;
        })]));
      await trigger.scrollIntoViewIfNeeded();
      const before = await layout();
      await trigger.click();
      const sheet = page.getByRole("dialog", { name: "Daily Cards" });
      await sheet.waitFor();
      assert.equal(await layout(), before, `${who}: opening Daily Cards leaves the page layout unchanged`);
      assert.ok(await sheet.evaluate((d) => d.contains(document.activeElement)), `${who}: focus moves into the sheet`);
      // A native modal cycles its controls and the browser's own UI (document.body here), never the page.
      for (let i = 0; i < 6; i++) {
        await page.keyboard.press("Tab");
        assert.ok(await sheet.evaluate((d) => d.contains(document.activeElement) || document.activeElement === document.body), `${who}: focus stays in the sheet (Tab ${i + 1})`);
      }
      assert.ok(await sheet.evaluate((d) => d.contains(document.activeElement)), `${who}: focus wraps back into the sheet`);
      await sheet.getByRole("link", { name: /NHL Cheat Sheet/ }).waitFor({ timeout: 60000 });
      assert.match(await sheet.innerText(), /NHL Cheat Sheet/);
      // The NBA builder sits beside NHL's (Mike, Dec 29).
      assert.equal(await sheet.getByRole("link", { name: /NBA Cheat Sheet/ }).getAttribute("href"), "/nba?tab=cheat-sheet", `${who}: NBA cheat sheet builder`);
      await assertDeskLinks(sheet, who);
      const count = await sheet.locator("li").count();
      assert.equal(await trigger.locator("small").count(), count ? 1 : 0, `${who}: badge only for real cards`);
      if (count) assert.equal(await trigger.locator("small").innerText(), String(count));
      else assert.match(await sheet.innerText(), /No daily cards have been published/);
      await page.screenshot({ path: `artifacts/ui-smoke/zone-daily-drawer-${width}.png` });
      const box = await sheet.boundingBox();
      assert.ok(box.y >= 0 && box.y + box.height <= (width < 600 ? 860 : 1000) + 1, `${who}: sheet within the viewport`);
      await page.keyboard.press("Escape");
      await sheet.waitFor({ state: "hidden" });
      assert.equal(await trigger.evaluate((b) => b === document.activeElement), true, `${who}: focus returns to Daily Cards`);
      assert.equal(await layout(), before, `${who}: closing Daily Cards leaves the page where it was`);
      await trigger.click();
      await sheet.getByRole("button", { name: "Close Daily Cards" }).click();
      await sheet.waitFor({ state: "hidden" });
      assert.equal(await overflow(page), false, `${who}: no horizontal overflow`);
      await assertSportsDesk(page, who, width === 390);
      await assertPostActions(page, who);
      await assertZoneFooter(page,who);
      console.log(`ok ${who}: header, neutral spotlight, no empty cards, order, Daily Cards sheet, desk navigation and post action geometry`);
      await ctx.close();
    }
    // 1b. Guest: the join panel, no Daily Cards or daily cards.
    {
      const { ctx, page } = await open(width, "/community", false);
      const who = `/community guest @${width}`;
      await page.locator(".zone-join").waitFor({ timeout: 60000 });
      assert.equal(await page.getByRole("button", { name: /Daily Cards/ }).count(), 0, `${who}: no Daily Cards`);
      assert.equal(await page.locator(".zd-card").count(), 0, `${who}: no daily cards`);
      await assertZoneFooter(page,who);
      console.log(`ok ${who}: join panel only`);
      await ctx.close();
    }
    // Actual empty member feed shares the same compact footer, not only a design fixture.
    {
      const {ctx,page}=await open(width,"/community",true,async ctx=>{
        await ctx.route("**/rest/v1/rpc/community_feed*",r=>r.request().method()==="POST"?r.fulfill({headers:{"access-control-allow-origin":"*"},json:[]}):r.fallback());
        await ctx.route("**/rest/v1/ruby_cards*",r=>r.request().method()==="GET"?r.fulfill({headers:{"access-control-allow-origin":"*"},json:[]}):r.fallback());
      });
      try {
        await page.getByRole("heading",{name:"Be the first to start the conversation."}).waitFor({timeout:60000});
        await assertZoneFooter(page,`/community member empty @${width}`);
      } finally {await ctx.close();}
    }
    // 1c. Actual member Zone, delayed then failed Dealer requests. Desks are not cards.
    {
      let release;
      const pending = new Promise(resolve => { release = resolve; });
      let started = 0;
      let recover = false;
      let populated = false;
      const { ctx, page } = await open(width, "/community", true, async ctx => {
        await ctx.route("**/rest/v1/rpc/community_dealer_feed*", async route => {
          if (route.request().method() !== "POST") return route.fallback();
          const body = route.request().postDataJSON();
          if (body?.p_limit !== 60 || !["nba", "nhl"].includes(body?.p_sport)) {
            return route.fallback();
          }
          started++;
          await pending;
          if (recover) {
            const now = new Date();
            const cards = populated && body.p_sport === "nba" ? [{
              id: "fixture-real-volume", title: "NBA 3PT Volume", body: "", sport: "nba", legs: [],
              card: "nba-threes:" + new Intl.DateTimeFormat("en-CA", {
                timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit",
              }).format(now), created_at: now.toISOString(),
            }] : [];
            return route.fulfill({ status: 200, headers: { "access-control-allow-origin": "*" }, json: cards });
          }
          return route.fulfill({ status: 503, headers: { "access-control-allow-origin": "*" }, json: { code: "fixture", message: "fixture unavailable" } });
        });
      });
      const who = `/community pending/error @${width}`;
      try {
        const trigger = page.getByRole("button", { name: /Daily Cards/ });
        await trigger.waitFor({ timeout: 60000 });
        await trigger.click();
        const sheet = page.getByRole("dialog", { name: "Daily Cards" });
        await sheet.getByRole("status").filter({ hasText: "Loading daily cards" }).waitFor();
        await assertDeskLinks(sheet, who);
        assert.equal(await sheet.locator("li").count(), 0, `${who}: no pending cards`);
        assert.equal(await trigger.locator("small").count(), 0, `${who}: no pending count`);
        for (let i = 0; i < 100 && !started; i++) await new Promise(resolve => setTimeout(resolve, 100));
        assert.ok(started > 0, `${who}: actual Dealer request intercepted`);
        release();
        await sheet.getByRole("status").filter({ hasText: "Daily cards could not load" }).waitFor({ timeout: 60000 });
        await assertDeskLinks(sheet, who);
        assert.doesNotMatch(await sheet.innerText(), /No daily cards have been published/);
        assert.equal(await sheet.locator("li").count(), 0, `${who}: no error cards`);
        assert.equal(await trigger.locator("small").count(), 0, `${who}: no error count`);
        recover = true;
        await page.evaluate(() => window.dispatchEvent(new Event("focus")));
        await sheet.getByRole("link", { name: /NHL Cheat Sheet/ }).waitFor({ timeout: 60000 });
        assert.equal(await sheet.getByRole("status").count(), 0, `${who}: recover clears error`);
        assert.match(await sheet.innerText(), /No daily cards have been published yet today/);
        assert.equal(await sheet.locator("li").count(), 0, `${who}: shortcut is not a publication`);
        assert.equal(await trigger.locator("small").count(), 0, `${who}: successful empty response has no badge`);
        populated = true;
        await page.evaluate(() => window.dispatchEvent(new Event("focus")));
        const volume = sheet.getByRole("link", { name: /3PT Volume/ });
        await volume.waitFor({ timeout: 60000 });
        // Mike, Dec 29: a Daily Card opens as a PDF in a new tab, not in the feed.
        assert.match(await volume.getAttribute("href"), /^\/api\/zone\/card-pdf\/threes\/\d{4}-\d{2}-\d{2}$/);
        assert.equal(await volume.getAttribute("target"), "_blank");
        assert.equal(await trigger.locator("small").innerText(), "1", `${who}: one real publication`);
        assert.equal(await sheet.locator("li").count(), 1);
        assert.doesNotMatch(await sheet.innerText(), /No daily cards have been published/);
        assert.equal(await sheet.locator(".zd-desk-shortcut").count(), 2, `${who}: NBA and NHL builders`);
        await assertDeskLinks(sheet, who);
        await page.keyboard.press("Escape");
        await sheet.waitFor({ state: "hidden" });
        console.log(`ok ${who}: real delayed, failed and recovered requests; cards only, no desk links`);
      } finally {
        release();
        await ctx.close();
      }
    }

    // Line of the Day is never a fictional demo (Mike, Dec 30): a "no line" answer never calls the
    // retired owner-demo endpoint, and today's published pick stays up through tip-off until midnight ET.
    for(const width of [390,430,1440]){
      const fixed="2026-12-29T15:00:00.000Z",now=Date.parse(fixed),iso=n=>new Date(now+n).toISOString();
      const pick={kind:"published",id:"fixture-published",sport:"nba",eventId:"fixture-event",matchup:"Fixture Away @ Fixture Home",selectionLabel:"Fixture Wing",market:"Points",side:"over",threshold:13.5,americanPrice:-112,book:"FanDuel",quotedAt:iso(-5*3600000),startAt:iso(6*3600000),expiresAt:iso(9*3600000),reasoning:"Synthetic published reason.",gameState:"upcoming",gamblyText:null};
      let body={line:null},demoCalls=0;
      const {ctx,page}=await open(width,"/community",true,async ctx=>{
        await ctx.route("**/api/zone/line-of-day",route=>route.fulfill({json:body}));
        await ctx.route("**/api/consumer/owner-line-demo",route=>{demoCalls++;return route.fulfill({status:404,json:{enabled:false}})});
      },fixed);
      try{
        const card=page.locator(".zd-line-of-day");
        await card.getByText("No line published yet today.",{exact:true}).waitFor({timeout:60000});
        assert.equal(await page.locator(".zd-owner-line-demo").count(),0);
        assert.doesNotMatch(await page.locator("main").innerText(),/Sample City|Mock sportsbook|fictional|Demo Pick/i);
        body={line:pick};await page.evaluate(()=>window.dispatchEvent(new Event("focus")));
        await card.getByText("Fixture Wing Over 13.5 Points",{exact:true}).waitFor();
        assert.equal(await card.locator(".zd-price").innerText(),"-112");
        assert.match(await card.innerText(),/Today’s pick[\s\S]*Published /i);
        assert.equal(await card.getByRole("button",{name:/Open with Gambly/}).count(),0,"published price is not transferred");
        assert.equal(await card.getByRole("link",{name:"Open Gambly (no prefill)"}).count(),1);
        assert.equal(await overflow(page),false);
        // After tip-off the pick stays (Live), with no handoff.
        body={line:{...pick,quotedAt:iso(-9*3600000),startAt:iso(-3600000),expiresAt:iso(2*3600000),gameState:"live"}};
        await page.evaluate(()=>window.dispatchEvent(new Event("focus")));
        await card.getByText(/^Live$/i).waitFor();
        await card.getByText("Fixture Wing Over 13.5 Points",{exact:true}).waitFor();
        assert.equal(await card.getByRole("link",{name:/Open Gambly/}).count(),0);
        assert.equal(demoCalls,0,"owner demo endpoint never called");
        console.log(`ok published line @${width}: no demo, pick shown before and after tip-off, no transfer, no overflow`);
      }finally{await ctx.close()}
    }
    // Single current line from server: exact side, current price, and a real existing Gambly
    // 21+ copy dialog. No external navigation, actual account, real event or wager in the fixture.
    {
      const fixed="2026-12-29T15:00:00.000Z",now=Date.parse(fixed),iso=n=>new Date(now+n).toISOString();
      const original={id:"fixture-authorized-choice",sport:"nhl",eventId:"fixture-event",matchup:"Fixture Away @ Fixture Home",market:"Moneyline",selectionLabel:"Fixture Home",side:"home",threshold:null,americanPrice:-115,book:"FanDuel",quotedAt:iso(-60000),expiresAt:iso(60000),startAt:iso(3600000),reasoning:"Synthetic matchup explanation, not real research.",gamblyText:"NHL: Fixture Home moneyline (Fixture Away @ Fixture Home, Dec 29, 2026 ET)"};
      let response=original,requests=0;
      const {ctx,page}=await open(width,"/community",true,async ctx=>{
        await ctx.route("**/api/zone/line-of-day",route=>{requests++;assert.equal(route.request().method(),"GET");assert.equal(route.request().headers().authorization,"Bearer smoke");return route.fulfill({json:{line:response}})});
      },fixed);
      try{
        const card=page.locator(".zd-line-of-day");await card.getByText("Fixture Home Moneyline",{exact:true}).waitFor({timeout:60000});
        assert.equal(await card.locator(".zd-price").innerText(),"-115");assert.match(await card.innerText(),/FanDuel/);
        assert.equal(await card.getByRole("link",{name:"Open matchup"}).count(),0);
        const button=card.getByRole("button",{name:/Open with Gambly/});await button.waitFor();
        assert.equal(await card.getByRole("button",{name:/Kalshi/}).count(),0);
        assert.equal(await overflow(page),false);
        await checkLineFooter(card,width,false);
        if(width===390){
          await page.setViewportSize({width:320,height:844});
          await checkLineFooter(card,320,false);
          await page.setViewportSize({width,height:844});
        }
        const before=requests;
        await button.click();const modal=page.getByRole("dialog",{name:"Copy here. Paste in Gambly."});await modal.waitFor({timeout:60000});
        assert.ok(requests>before,"exact server line rechecked before opening");
        assert.equal(await modal.getByRole("link",{name:/Open Gambly|Continue to Gambly/}).count(),0);
        await modal.getByRole("checkbox",{name:/21 or older/}).check();
        await modal.getByRole("button",{name:"Copy pick to clipboard"}).waitFor();
        assert.equal(await modal.getByRole("link",{name:/Open Gambly|Continue to Gambly/}).count(),0);
        await modal.getByRole("button",{name:"Copy pick to clipboard"}).click();
        const outbound=modal.getByRole("link",{name:/Open Gambly/});await outbound.waitFor();
        assert.equal(await outbound.getAttribute("href"),"https://gambly.com/");
        // Do not navigate to Gambly. A new quote must close/revoke this old transfer.
        response={...original,americanPrice:-116,quotedAt:iso(-1000)};
        await page.evaluate(()=>window.dispatchEvent(new Event("focus")));
        await card.getByText("-116",{exact:true}).waitFor();await modal.waitFor({state:"detached"});
        response={...original,expiresAt:iso(-1)};
        await page.evaluate(()=>window.dispatchEvent(new Event("focus")));
        await card.getByText("No line published yet today.",{exact:true}).waitFor();
        assert.equal(await card.getByRole("button",{name:/Open with Gambly/}).count(),0);
        assert.equal(await card.getByRole("link",{name:"Open matchup"}).count(),0);
        console.log(`ok single current line @${width}: exact verified shape, yellow Gambly handoff/age copy, changed quote invalidates, expired fallback`);
      }finally{await ctx.close()}
    }
    // NBA editorial prop: a recorded observation remains a real card, but not a transferable quote.
    // Current quote fixture is hypothetical and synthetic; no external navigation or actual wager.
    {
      const fixed="2026-12-29T15:00:00.000Z",now=Date.parse(fixed),iso=n=>new Date(now+n).toISOString();
      const original={id:"fixture-approved-prop",sport:"nba",eventId:"fixture-event",matchup:"Fixture Away @ Fixture Home",market:"Rebounds",selectionLabel:"Fixture Guard",athleteId:"1234567",team:"ORL",side:"under",threshold:3.5,americanPrice:-108,book:"FanDuel",quotedAt:iso(-3600000),quoteExpiresAt:iso(-1800000),expiresAt:iso(3600000),startAt:iso(3600000),reasoning:"Synthetic supported editorial context.",availabilityLabel:"Availability reviewed; lineup unconfirmed",quoteStatus:"reviewed-last-seen",transferEligible:false,gamblyText:null};
      const copy="NBA: Fixture Guard Under 3.5 rebounds (Fixture Away @ Fixture Home, Dec 29, 2026 ET)";
      let response=original,requests=0,ownerChecks=0,outbound=[];
      const {ctx,page}=await open(width,"/community",true,async ctx=>{
        ctx.on("request",req=>{if(/(^|\.)gambly\.com$/.test(new URL(req.url()).hostname)&&req.isNavigationRequest())outbound.push({url:req.url(),method:req.method(),postData:req.postData(),referer:req.headers().referer??null})});
        await ctx.route("https://gambly.com/**",route=>route.request().url()==="https://gambly.com/"&&route.request().method()==="GET"&&!route.request().postData()?route.fulfill({status:200,contentType:"text/html",body:"<title>Local synthetic destination</title><p>No actual Gambly call.</p>"}):route.abort());
        await ctx.addInitScript(()=>{window.__propCopied=null;Object.defineProperty(navigator,"clipboard",{configurable:true,value:{writeText:async text=>{window.__propCopied=text}}})});
        await ctx.route("**/api/zone/line-of-day",route=>{requests++;assert.equal(route.request().headers().authorization,"Bearer smoke");return route.fulfill({json:{line:response}})});
        await ctx.route("**/api/consumer/owner-line-demo",route=>{ownerChecks++;return route.fulfill({status:404,json:{enabled:false}})});
      },fixed);
      try{
        const card=page.locator(".zd-line-of-day"),modal=page.getByRole("dialog",{name:"Copy here. Paste in Gambly."});
        await card.getByText("Fixture Guard Under 3.5 Rebounds",{exact:true}).waitFor({timeout:60000});
        assert.equal(await card.locator(".zd-price").innerText(),"-108");
        assert.match(await card.innerText(),/Recorded quote[\s\S]*Reviewed quote · as of/);
        assert.match(await card.innerText(),/Availability reviewed; lineup unconfirmed/);
        const direct=await assertDirectGambly(card);assert.equal(await modal.count(),0);
        assert.equal(await page.evaluate(()=>window.__propCopied),null);
        assert.deepEqual(outbound,[]);
        // Intercept the destination inside the synthetic browser: a plain GET with no payload, no external network.
        const [popup]=await Promise.all([page.waitForEvent("popup"),direct.click()]);
        await popup.getByText("No actual Gambly call.").waitFor();
        assert.deepEqual(outbound,[{url:"https://gambly.com/",method:"GET",postData:null,referer:null}]);
        assert.equal(await popup.evaluate(()=>window.opener===null),true);
        assert.equal(await page.evaluate(()=>window.__propCopied),null);assert.equal(await modal.count(),0);
        await popup.close();await assertDirectGambly(card);
        assert.equal(await overflow(page),false);
        const order=await card.evaluate(el=>[".zd-card-top",".zd-bet-line",".zd-bet-foot",".zd-bet-why"].map(s=>el.querySelector(s).getBoundingClientRect().top));assert.ok(order.every((v,i)=>i===0||v>order[i-1]));
        // Independent reviewed quote moved: preserve exact earlier observation, never label it latest.
        response={...original,quoteStatus:"review-required"};
        await page.evaluate(()=>window.dispatchEvent(new Event("focus")));
        await card.getByText("Review required",{exact:true}).waitFor();
        assert.match(await card.innerText(),/Recheck quote/);
        assert.equal(await card.locator(".zd-price").innerText(),"-108");
        await assertDirectGambly(card);
        // Physical-phone bug regression: document overflow can be hidden while a child
        // visibly exits the card. Measure its actual rect, text and CTA, even at 320.
        await checkLineFooter(card,width,"direct");
        if(width===390){
          await page.setViewportSize({width:320,height:844});
          await checkLineFooter(card,320,"direct");
          await page.setViewportSize({width,height:844});
        }
        // A formerly transferable prop whose quote clock expired is not the explicit
        // nontransferable editorial case. Keep its transfer action disabled.
        response={...original,transferEligible:true,gamblyText:copy};
        await page.evaluate(()=>window.dispatchEvent(new Event("focus")));
        await card.getByRole("button",{name:"Gambly unavailable for this line"}).waitFor();
        assert.equal(await card.getByRole("button",{name:"Gambly unavailable for this line"}).isDisabled(),true);
        assert.equal(await card.getByRole("link").count(),0);
        // Hypothetical future qualifying exact quote: only then enable existing age/copy dialog.
        response={...original,quotedAt:iso(-60000),quoteExpiresAt:iso(60000),quoteStatus:"reviewed-last-seen",transferEligible:true,gamblyText:copy};
        await page.evaluate(()=>window.dispatchEvent(new Event("focus")));
        await card.getByText("Current quote",{exact:true}).waitFor();
        const before=requests;await card.getByRole("button",{name:/Open with Gambly/}).click();await modal.waitFor({timeout:60000});assert.ok(requests>before);
        assert.equal(await modal.getByRole("link").count(),0);
        await modal.getByRole("checkbox",{name:/21 or older/}).check();
        await modal.getByRole("button",{name:"Copy pick to clipboard"}).click();
        const destination=modal.getByRole("link",{name:/Open Gambly/});await destination.waitFor();
        assert.equal(await destination.getAttribute("href"),"https://gambly.com/");
        assert.equal(await page.evaluate(()=>window.__propCopied),copy);
        // A source change invalidates the open transfer; previously reviewed price stays visible.
        response={...original,quoteStatus:"review-required"};
        await page.evaluate(()=>window.dispatchEvent(new Event("focus")));
        await modal.waitFor({state:"detached"});await card.getByText("Review required",{exact:true}).waitFor();
        await assertDirectGambly(card);
        assert.equal(await card.locator(".zd-price").innerText(),"-108");
        assert.equal(ownerChecks,0);assert.equal(outbound.length,1);
        // Noncanonical prop copy is rejected instead of passing the wrong selection.
        response={...original,quotedAt:iso(-60000),quoteExpiresAt:iso(60000),transferEligible:true,gamblyText:copy.replace("Under","Over")};
        await page.evaluate(()=>window.dispatchEvent(new Event("focus")));
        await card.getByText("No line published yet today.",{exact:true}).waitFor();
        assert.equal(await card.getByRole("button",{name:/Open with Gambly/}).count(),0);assert.equal(ownerChecks,0);
        assert.equal(await card.getByRole("link",{name:"Open Gambly (no prefill)"}).count(),0);
        response=original;await page.evaluate(()=>window.dispatchEvent(new Event("focus")));await assertDirectGambly(card);
        response={...original,expiresAt:iso(-1)};await page.evaluate(()=>window.dispatchEvent(new Event("focus")));
        await card.getByText("No line published yet today.",{exact:true}).waitFor();
        assert.equal(await card.getByRole("link",{name:"Open Gambly (no prefill)"}).count(),0);
        assert.equal(outbound.length,1);
        console.log(`ok NBA prop @${width}: recorded/moved exact side, direct no-prefill navigation, synthetic eligible copy/recheck, wrong copy fails closed`);
      }finally{await ctx.close()}
    }
    // 1d. Actual signed-in all-sport research index. A real NHL publication (synthetic fixture)
    // remains useful even with an NBA historical single-play and no affirmative availability.
    if (width === 390) {
      // Keep the synthetic session within its actual 24-hour expiry even if init-script
      // ordering uses the host clock. 17:00 UTC is midday ET in either DST season.
      const fixed = new Date(new Date().toISOString().slice(0,10)+"T17:00:00Z").toISOString();
      const before = ms => new Date(Date.parse(fixed)-ms).toISOString();
      const dealer = "00000000-0000-4000-8000-0000000000de";
      const id = "00000000-0000-4000-8000-0000000000ab";
      const posts = [
        { id, user_id:dealer,author_name:"Fixture Dealer",kind:"talk",sport:"nhl", title:"NHL Charts · Fixture Away @ Fixture Home",
          body:"Fixture research only",legs:[],card:"nhl-charts:00000000-0000-4000-8000-0000000000cd",created_at:before(60000) },
        { id:"00000000-0000-4000-8000-0000000000ac",user_id:dealer,author_name:"Fixture Dealer",kind:"talk",sport:"nba",
          title:"Sample Guard Over 20.5 points",body:"99% historical",legs:["Sample Guard Over 20.5 (-110 at FanDuel)"],
          card:"vq-publication:v1",created_at:before(120000) },
        { id:"00000000-0000-4000-8000-0000000000ad",user_id:"00000000-0000-4000-8000-0000000000ee",
          author_name:"TheDealer",kind:"talk",sport:"nba",title:"Spoofed card",body:"not the configured publisher",
          legs:[],card:"vq-publication:v1",created_at:before(30000) }
      ];
      let unavailable=false,archiveOnly=false,published=false,reads=0,registryReads=0,feedReads=0,sheetReads=0;
      const {ctx,page}=await open(width,"/community",true,async ctx=>{
        await ctx.route("**/rest/v1/rpc/desk_data*",r=>r.request().method()==="POST"?r.fulfill({headers:{"access-control-allow-origin":"*"},json:{games:[]}}):r.fallback());
        await ctx.route("**/rest/v1/rpc/sports_home*",r=>r.request().method()==="POST"?r.fulfill({headers:{"access-control-allow-origin":"*"},json:{version:1,sport:r.request().postDataJSON()?.p_sport,games:[]}}):r.fallback());
        await ctx.route("**/rest/v1/nba_games*",route=>route.request().method()==="GET"?route.fulfill({headers:{"access-control-allow-origin":"*"},json:[{id:"fixture-current-game",slug:"fixture-away-home",away_team:"Fixture Away",home_team:"Fixture Home",tipoff:new Date(Date.parse(fixed)+3600000).toISOString(),status:"STATUS_SCHEDULED",tipoff_tbd:false}]}):route.fallback());
        // The normal stub is already configured with this exact Dealer UUID; let its
        // real RPC/CORS path respond rather than mock an OPTIONS response as JSON.
        ctx.on("request",req=>{if(req.method()==="POST"&&new URL(req.url()).pathname.endsWith("/rpc/zone_dealer_identity"))registryReads++;});
        await ctx.route("**/rest/v1/rpc/community_feed*",route=>{if(route.request().method()!=="POST")return route.fallback();feedReads++;return route.fulfill({headers:{"access-control-allow-origin":"*"},json:published?[posts[0]]:[]})});
        await ctx.route("**/api/zone/line-of-day",route=>route.fulfill({json:{line:null}}));
        await ctx.route("**/api/consumer/owner-line-demo",route=>route.fulfill({status:404,json:{enabled:false}}));
        await ctx.route("**/rest/v1/rpc/community_dealer_feed*",route=>{
          if(route.request().method()!=="POST")return route.fallback();
          const b=route.request().postDataJSON();
          if(b?.p_limit===60&&["nba","nhl"].includes(b?.p_sport)){sheetReads++;return route.fulfill({headers:{"access-control-allow-origin":"*"},json:published&&b.p_sport==="nhl"?[posts[0]]:[]})}
          if(b?.p_sport!=="all" || b?.p_limit!==100)return route.fallback();
          reads++;
          return unavailable ? route.fulfill({status:503,headers:{"access-control-allow-origin":"*"},json:{message:"fixture unavailable"}}) : route.fulfill({headers:{"access-control-allow-origin":"*"},json:archiveOnly?[{...posts[0],created_at:before(25*3600000)}]:published?posts:[]});
        });
      },fixed);
      try {
        const spotlight=page.locator(".zd-research-spotlight");
        await spotlight.waitFor({timeout:60000});
        for(let i=0;i<100&&(!reads||!registryReads);i++) await new Promise(r=>setTimeout(r,100));
        assert.ok(registryReads>0,"actual configured Dealer identity request made");
        assert.ok(reads>0,"actual all-sport Dealer feed intercepted");
        await spotlight.getByText("Check Daily Cards for today’s research.",{exact:true}).waitFor({timeout:60000});
        assert.doesNotMatch(await spotlight.innerText(),/NHL matchup charts|Fixture Away|Fixture Home/);
        await page.getByRole("heading",{name:"Be the first to start the conversation."}).waitFor();
        const beforePublication={reads,feedReads,sheetReads};published=true;
        const feedArrived=page.waitForResponse(r=>r.url().endsWith("/rpc/community_feed")&&r.request().method()==="POST");
        await page.evaluate(()=>window.dispatchEvent(new Event("focus")));await feedArrived;
        await page.getByRole("button",{name:/Daily Cards/}).click();
        const dailySheet=page.getByRole("dialog",{name:"Daily Cards"});await dailySheet.waitFor();
        const chart=dailySheet.getByRole("link",{name:/Fixture Away @ Fixture Home/});await chart.waitFor({timeout:60000});
        assert.equal(await chart.getAttribute("href"),"/api/zone/card-pdf/nhl/00000000-0000-4000-8000-0000000000cd");
        await page.keyboard.press("Escape");await dailySheet.waitFor({state:"hidden"});
        assert.ok(reads>beforePublication.reads&&feedReads>beforePublication.feedReads&&sheetReads>beforePublication.sheetReads,"new Dealer publication read in both surfaces");
        assert.doesNotMatch(await spotlight.innerText(),/NHL matchup charts|Fixture Away|Fixture Home/);
        assert.equal(await page.locator(".zone-post").count(),0,"Dealer publication never in ordinary feed");
        assert.equal(await spotlight.locator("[data-spotlight-counts]").count(),0);
        assert.doesNotMatch(await spotlight.innerText(),/No current favorite|Reviewed .*certified/);
        // Mike, Dec 29: no link from the spotlight into the Dealer-filtered feed.
        assert.equal(await spotlight.getByRole("link",{name:/Open original research/}).count(),0);
        assert.equal(await spotlight.locator('a[href*="/community"]').count(),0);
        assert.doesNotMatch(await spotlight.innerText(),/Sample Guard|20\.5|-110|99%|Spoofed card/);
        assert.equal(await spotlight.locator(".zd-price,.zd-verified").count(),0);
        archiveOnly=true;
        await page.evaluate(()=>window.dispatchEvent(new Event("focus")));
        await spotlight.getByText("Check Daily Cards for today’s research.",{exact:true}).waitFor({timeout:60000});assert.equal(await spotlight.getByRole("link",{name:"Open matchup"}).count(),0);
        assert.equal(await spotlight.getByRole("link",{name:/Recent research/}).count(),0);
        assert.equal(await spotlight.locator('a[href*="/community"]').count(),0);
        unavailable=true;
        await page.evaluate(()=>window.dispatchEvent(new Event("focus")));
        await spotlight.getByText("Check Daily Cards for today’s research.",{exact:true}).waitFor({timeout:60000});assert.equal(await spotlight.getByRole("link",{name:"Open matchup"}).count(),0);
        assert.equal(await spotlight.getByText("Fixture Away vs Fixture Home",{exact:true}).count(),0);assert.equal(await spotlight.getByRole("button",{name:/Open with Gambly/}).count(),0);
        await spotlight.getByRole("link",{name:/Open original research|Recent research:/}).waitFor({state:"detached"});
        assert.equal(await spotlight.getByRole("link",{name:/Open original research|Recent research:/}).count(),0);
        assert.equal(await spotlight.locator("[data-spotlight-counts]").count(),0);
        console.log("ok new Dealer Daily Card stays inside Daily Cards, never hero or ordinary feed; no false side or link");
      } finally {await ctx.close();}
    }
    // 2. Fixture states.
    {
      const { ctx, page } = await open(width, "/design-preview/zone", false);
      const who = `fixture @${width}`;
      const bet = page.locator(".zd-bet");
      await bet.waitFor({ timeout: 60000 });
      assert.match(await bet.innerText(), /Fixture Guard over 24\.5[\s\S]*-112[\s\S]*Sample Book[\s\S]*Seen [\s\S]*Pass when nothing qualifies/);
      assert.equal(await bet.locator(".zd-verified").count(), 0, `${who}: no Verified badge unless verified`);
      assert.match(await bet.getByRole("link", { name: /View Research/ }).getAttribute("href"), /#research$/);
      assert.doesNotMatch(await bet.innerText(), /tail|wager now|bet now/i);
      await page.getByRole("button", { name: /Daily Cards/ }).click();
      const mixedSheet = page.getByRole("dialog", { name: "Daily Cards" });
      await assertDeskLinks(mixedSheet, who);
      assert.equal(await mixedSheet.locator("li").count(), 3);
      assert.equal(await page.locator(".zd-cards-trigger small").innerText(), "3");
      assert.equal(await mixedSheet.locator(".zd-desk-shortcut").count(), 1);
      await page.keyboard.press("Escape");
      await mixedSheet.waitFor({ state: "hidden" });
      // Trivia: 2x2 before answering, nothing revealed; then the answer, explanation and source.
      const trivia = page.locator(".zd-trivia");
      const choices = trivia.locator(".zd-choices button");
      assert.equal(await choices.count(), 4);
      if (width >= 360) {
        const tops = await choices.evaluateAll((b) => b.map((x) => Math.round(x.getBoundingClientRect().top)));
        assert.equal(new Set(tops).size, 2, `${who}: trivia is 2x2`);
      }
      assert.equal(await trivia.locator(".zd-reveal").count(), 0, `${who}: no answer before voting`);
      await choices.nth(0).click();
      await trivia.locator(".zd-reveal").waitFor();
      assert.match(await trivia.locator(".zd-reveal").innerText(), /Your answer: Sample Hawks · Answer: Sample Bears[\s\S]*Fictional explanation[\s\S]*Source: Sample source/);
      assert.equal(await choices.nth(1).isDisabled(), true, `${who}: one answer`);
      // This or That: no percentages before voting; after voting, the split, total and your pick.
      const poll = page.locator(".zd-tot");
      assert.equal(await poll.locator(".zd-tot-pct").count(), 0, `${who}: hidden split before voting`);
      await poll.locator(".zd-tot-option").nth(1).click();
      await poll.locator(".zd-tot-pct").first().waitFor();
      assert.deepEqual(await poll.locator(".zd-tot-pct").allInnerTexts(), ["58%", "42%"], `${who}: server split`);
      assert.match(await poll.locator(".zd-tot-foot").innerText(), /12 votes cast/);
      assert.equal(await poll.locator('[data-mine]').innerText().then((t) => /Longname/.test(t)), true);
      // Poll states.
      const states = {
        closed: /Voting is closed|2,100 votes[\s\S]*Result: Fixture Guard/,
        canceled: /canceled, so the poll is closed/,
        unavailable: /reported unavailable, so voting is closed/,
        tie: /100 votes cast · tied/,
        zero: /No votes yet/,
      };
      for (const [state, text] of Object.entries(states)) {
        await page.getByRole("button", { name: `poll ${state}` }).click();
        await page.waitForTimeout(100);
        assert.match(await poll.innerText(), text, `${who}: poll ${state}`);
        if (state !== "tie") assert.equal(await poll.locator(".zd-tot-option").first().isDisabled(), true, `${who}: ${state} cannot vote`);
      }
      // Failed saves roll back and say so.
      await page.getByRole("button", { name: "poll open" }).click();
      await page.getByRole("button", { name: "failing saves" }).click();
      await trivia.locator(".zd-choices button").first().click();
      await trivia.getByRole("alert").waitFor();
      assert.equal(await trivia.locator(".zd-reveal").count(), 0, `${who}: failed answer reveals nothing`);
      assert.equal(await trivia.locator(".zd-choices button").first().isDisabled(), false, `${who}: can retry the answer`);
      await poll.locator(".zd-tot-option").first().click();
      await poll.getByRole("alert").waitFor();
      assert.equal(await poll.locator(".zd-tot-pct").count(), 0, `${who}: failed vote shows no split`);
      // Empty data: neutral Spotlight, no trivia, no poll, an honest empty sheet.
      await page.getByRole("button", { name: "empty data" }).click();
      await bet.getByText("No line published yet today.",{exact:true}).waitFor({timeout:60000});
      assert.match(await bet.innerText(), /Line of the Day[\s\S]*No line published yet today/i);
      assert.doesNotMatch(await bet.innerText(),/No current favorite|Reviewed .*certified|Current quotes not independently/i);
      assert.equal(await bet.getByRole("link").count(),0);assert.equal(await bet.getByRole("button",{name:/Open with Gambly/}).count(),0);
      assert.equal(await bet.locator(".zd-price,.zd-verified").count(),0);
      assert.equal(await page.locator(".zd-trivia, .zd-tot").count(), 0);
      await page.getByRole("button", { name: /Daily Cards/ }).click();
      const emptySheet = page.getByRole("dialog", { name: "Daily Cards" });
      assert.match(await emptySheet.innerText(), /No daily cards have been published yet today/);
      await assertDeskLinks(emptySheet, who);
      assert.equal(await emptySheet.locator("li").count(), 0, `${who}: no synthetic cards`);
      assert.equal(await page.locator(".zd-cards-trigger small").count(), 0, `${who}: links don't inflate count`);
      await page.keyboard.press("Escape");
      assert.equal(await overflow(page), false, `${who}: no horizontal overflow`);
      console.log(`ok ${who}: pick, trivia reveal, poll split and states, failed saves, empty data`);
      await ctx.close();
    }
  }
} finally {
  await browser.close();
}
