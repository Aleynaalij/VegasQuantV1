// Run with the UI smoke stub and app on port 3100, as scripts/ui-smoke/check.mjs.
const playwrightModule = await import(process.env.PLAYWRIGHT_MODULE || "playwright");
const pw = playwrightModule.default || playwrightModule;
import assert from "node:assert/strict";
const browser = await pw.chromium.launch({
  headless: true,
  executablePath: process.env.CHROMIUM_PATH || undefined,
  args: ["--no-sandbox", "--disable-dev-shm-usage", "--disable-gpu"],
});
const uid = "00000000-0000-4000-8000-000000000001",
  post = "00000000-0000-4000-8000-000000000004",
  comment = "00000000-0000-4000-8000-000000000005";
for (const width of [390, 430, 1440]) {
  const ctx = await browser.newContext({ viewport: { width, height: 950 } });
  await ctx.addInitScript((uid) => {
    localStorage.setItem(
      "sb-127-auth-token",
      JSON.stringify({
        access_token: "smoke",
        token_type: "bearer",
        expires_in: 86400,
        expires_at: Math.floor(Date.now() / 1000) + 86400,
        refresh_token: "smoke",
        user: {
          id: uid,
          aud: "authenticated",
          role: "authenticated",
          email: "fixture@example.com",
          app_metadata: {},
          user_metadata: {},
          created_at: "2026-10-01T00:00:00Z",
        },
      }),
    );
  }, uid);
  let rows = [
    {
      id: "00000000-0000-4000-8000-000000000006",
      recipient_id: uid,
      actor_id: "actor",
      actor_name: "Sarah",
      actor_avatar: null,
      type: "comment",
      content_id: comment,
      message: "commented on your post: This is awesome!",
      priority: "high",
      deep_link: `/community?sport=nfl&post=${post}&comment=${comment}#comment-${comment}`,
      event_count: 1,
      actor_names: ["Sarah"],
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
      read_at: null,
      viewed_at: null,
    },
    {
      id: "00000000-0000-4000-8000-000000000007",
      recipient_id: uid,
      actor_id: "actor",
      actor_name: "John",
      actor_avatar: null,
      type: "like",
      message: "liked your post.",
      priority: "medium",
      deep_link: `/community?post=${post}`,
      event_count: 29,
      actor_names: ["John", "Sarah"],
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
      read_at: null,
      viewed_at: null,
    },
  ];
  let prefs = {
    user_id: uid,
    disabled_types: [],
    push_enabled: false,
    email_enabled: false,
    sound_enabled: false,
    haptics_enabled: false,
    batch_minutes: 5,
    timezone: "America/New_York",
    quiet_enabled: false,
    quiet_start: 22,
    quiet_end: 8,
  };
  await ctx.route("**/rest/v1/community_profiles*", (r) =>
    r.fulfill({
      json: {
        username: "FixtureUser",
        avatar: "data:image/jpeg;base64,/9j/2Q==",
        region: "Sample",
        visible: true,
      },
    }),
  );
  await ctx.route("**/rest/v1/notification_preferences*", (r) => {
    if (r.request().method() === "POST") {
      prefs = r.request().postDataJSON();
      return r.fulfill({ status: 201, json: null });
    }
    return r.fulfill({ json: prefs });
  });
  const originalRows=rows.map(n=>({...n}));
  // 154 unread and a read row: clear must cover records beyond the first 40.
  for(let i=0;i<153;i++)rows.push({...rows[1],id:`00000000-0000-4000-8000-${String(i+100).padStart(12,"0")}`,
    actor_name:"Fixture older activity",actor_names:["Fixture older activity"],event_count:1,
    updated_at:new Date(Date.now()-60000*(i+1)).toISOString(),read_at:i===152?new Date().toISOString():null});
  const snapshots=new Map();let sequence=0,failNext=false,arriveOnClear=false,readMode="v1",legacyCalls=0,unexpectedV1=0;
  const counts=()=>({unread:rows.filter(n=>!n.read_at).length,unviewed:rows.filter(n=>!n.viewed_at).length,messages:0});
  await ctx.route("**/rest/v1/rpc/notification_drawer_counts_v1",r=>readMode==="v1"?r.fulfill({json:counts()}):r.fulfill({status:readMode==="missing"?404:403,json:{code:readMode==="missing"?"PGRST202":"42501",message:"synthetic unavailable"}}));
  await ctx.route("**/rest/v1/rpc/notification_counts",r=>{legacyCalls++;return r.fulfill({json:counts()})});
  await ctx.route("**/rest/v1/rpc/notification_inbox",r=>r.fulfill({json:{items:rows,snapshot_at:new Date().toISOString()}}));
  await ctx.route("**/rest/v1/rpc/notification_drawer_page_v1",r=>{
    if(readMode!=="v1"){unexpectedV1++;return r.fulfill({status:403,json:{message:"unexpected v1 page/action"}})}
    const p=r.request().postDataJSON();
    const token=p.p_token||`00000000-0000-4000-8000-${String(++sequence+10000).padStart(12,"0")}`;
    if(!p.p_token)snapshots.set(token,new Map(rows.map(n=>[n.id,n.updated_at])));
    const snap=snapshots.get(token);
    if(!snap)return r.fulfill({status:400,json:{message:"snapshot expired"}});
    const visible=rows.filter(n=>snap.get(n.id)===n.updated_at).sort((a,b)=>b.updated_at.localeCompare(a.updated_at)||b.id.localeCompare(a.id))
      .filter(n=>!p.p_before||n.updated_at<p.p_before||(n.updated_at===p.p_before&&n.id<p.p_id));
    return r.fulfill({json:{items:visible.slice(0,40),snapshot:token,snapshot_at:new Date().toISOString(),counts:counts()}});
  });
  await ctx.route("**/rest/v1/rpc/notification_drawer_dismiss_v1",r=>{
    if(readMode!=="v1"){unexpectedV1++;return r.fulfill({status:403,json:{message:"unexpected v1 page/action"}})}
    const p=r.request().postDataJSON();
    if(failNext){failNext=false;return r.fulfill({status:500,json:{message:"synthetic failure"}})}
    if(p.p_snapshot&&arriveOnClear){
      arriveOnClear=false;
      const old=rows.find(n=>n.id===originalRows[0].id);
      if(old)old.updated_at=new Date(Date.now()+1000).toISOString();
      rows.push({...originalRows[1],id:"00000000-0000-4000-8000-000000009999",actor_name:"New event",actor_names:["New event"],event_count:1});
    }
    const snapshot=p.p_snapshot?snapshots.get(p.p_snapshot):null;
    const oldLength=rows.length;
    rows=rows.filter(n=>p.p_id?!(n.id===p.p_id&&n.updated_at===p.p_version):snapshot?.get(n.id)!==n.updated_at);
    return r.fulfill({json:{dismissed:oldLength-rows.length,counts:counts()}});
  });
  await ctx.route("**/rest/v1/rpc/notification_sync_updates", (r) =>
    r.fulfill({ json: null }),
  );
  await ctx.route("**/rest/v1/rpc/notification_pulse", (r) =>
    r.fulfill({ json: null }),
  );
  await ctx.route("**/rest/v1/rpc/community_activity", (r) =>
    r.fulfill({ json: [] }),
  );
  await ctx.route("**/api/notifications/channels", (r) =>
    r.fulfill({ json: { email: false, sms: false } }),
  );
  await ctx.route("**/rest/v1/rpc/community_post", (r) =>
    r.fulfill({
      json: {
        id: post,
        user_id: uid,
        author_name: "FixtureUser",
        title: "Community post",
        body: "A linked post",
        sport: "nfl",
        kind: "talk",
        legs: [],
        stake: null,
        created_at: new Date().toISOString(),
        reactions: 0,
        comments: 1,
        following: false,
        photo_path: null,
      },
    }),
  );
  await ctx.route("**/rest/v1/rpc/community_comments", (r) =>
    r.fulfill({
      json: [
        {
          id: comment,
          user_id: "actor",
          author_name: "Sarah",
          body: "This is awesome!",
          created_at: new Date().toISOString(),
          parent_id: null,
          reactions: 0,
          reacted: false,
        },
      ],
    }),
  );
  const page = await ctx.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto("http://127.0.0.1:3100/notifications", {
    waitUntil: "networkidle",
  });
  await page.waitForTimeout(1000);
  await page.evaluate(() =>
    document.querySelectorAll("dialog[open]").forEach((d) => d.close()),
  );
  await page.addStyleTag({ content: "nextjs-portal {display:none!important}" });
  await page.getByText("John, Sarah and 27 others liked your post.",{exact:true}).waitFor();
  const bell=page.getByRole("button",{name:"Notifications · 154 unread",exact:true}).first();
  await bell.waitFor();
  assert.equal(await bell.getByText("99+",{exact:true}).count(),1);
  assert.equal(await page.getByRole("searchbox",{name:"Search notifications"}).count(),0);
  await bell.click();
  const drawer=page.getByRole("dialog",{name:"Notifications"});
  await drawer.waitFor();
  await drawer.getByText("John, Sarah and 27 others liked your post.",{exact:true}).waitFor();
  assert.equal(await drawer.locator(".vq-notify-list li").count(),40);
  failNext=true;
  await drawer.getByRole("button",{name:"Dismiss John, Sarah and 27 others liked your post."}).click();
  await drawer.getByRole("alert").waitFor();
  await drawer.getByText("John, Sarah and 27 others liked your post.",{exact:true}).waitFor();
  assert.equal(rows.length,155);
  arriveOnClear=true;
  await drawer.getByRole("button",{name:"Clear all",exact:true}).click();
  await drawer.getByText("New event liked your post.",{exact:true}).waitFor();
  assert.equal(rows.length,2);
  assert.equal(await drawer.locator(".vq-notify-list li").count(),2);
  await drawer.getByRole("button",{name:"Dismiss New event liked your post."}).click();
  await page.waitForFunction(()=>document.querySelectorAll("dialog .vq-notify-list li").length===1);
  assert.equal(rows.length,1);
  await page.screenshot({path:`/tmp/vq-notification-drawer-${width}.png`});
  await drawer.getByRole("button",{name:"Close notifications"}).click();
  await drawer.waitFor({state:"hidden"});
  assert.equal(await page.getByRole("dialog",{name:"Notifications"}).count(),0);
  // Legacy settings remain functional.
  await page.locator(".notification-settings summary").first().click();
  await page.getByRole("checkbox", { name: "Likes", exact: true }).uncheck();
  await page
    .getByRole("button", { name: "Save preferences", exact: true })
    .click();
  await page
    .getByText("Notification preferences saved.", { exact: true })
    .waitFor();
  assert.ok(prefs.disabled_types.includes("like"));
  assert.equal(
    await page.evaluate(
      () => ((r) => { r.forEach((e) => (e.style.overflowX = "visible")); const w = document.documentElement.scrollWidth; r.forEach((e) => (e.style.overflowX = "")); return w; })([document.documentElement, document.body]) > innerWidth,
    ),
    false,
  );
  await page.screenshot({ path: `/tmp/vq-notifications-${width}.png` });
  await page.getByRole("button",{name:/Notifications · 1 unread/}).first().click();
  await page.getByRole("dialog",{name:"Notifications"}).getByRole("button",{name:/Sarah commented on your post/}).first().click();
  await page.waitForURL("**/community?**");
  await page.locator(`#comment-${comment}`).waitFor();
  assert.equal(
    await page
      .locator(`#comment-${comment}`)
      .getByText("This is awesome!", { exact: true })
      .count(),
    1,
  );
  // Real mounted missing-function fallback (no destructive legacy action).
  readMode="missing";rows=[{...originalRows[0]}];
  await page.goto("http://127.0.0.1:3100/notifications",{waitUntil:"networkidle"});
  await page.getByRole("button",{name:"Notifications · 1 unread",exact:true}).first().click();
  const legacy=page.getByRole("dialog",{name:"Notifications"});
  await legacy.getByText("Activity is read-only until the updated notification service is available.",{exact:true}).waitFor();
  const link=legacy.getByRole("link",{name:/Sarah commented on your post/});
  await link.waitFor();
  assert.equal(await link.getAttribute("href"),originalRows[0].deep_link);
  assert.equal(await legacy.getByRole("button",{name:"Clear all",exact:true}).isDisabled(),true);
  assert.equal(await legacy.getByRole("button",{name:/Dismiss /}).count(),0);
  assert.ok(legacyCalls>0);
  const priorCalls=legacyCalls;
  readMode="denied";
  await page.goto("http://127.0.0.1:3100/notifications",{waitUntil:"networkidle"});
  await page.getByRole("button",{name:"Notifications · reconnecting",exact:true}).first().click();
  await page.getByRole("dialog",{name:"Notifications"}).getByRole("button",{name:"Retry",exact:true}).waitFor();
  assert.equal(legacyCalls,priorCalls);
  assert.equal(unexpectedV1,0);
  assert.equal(errors.length, 0, errors.join("\n"));
  await ctx.close();
}
await browser.close();
console.log(
  "PASS mobile/desktop drawer, 99+ badge, snapshot clear, new version retention, rollback, settings and exact comment deep links.",
);


