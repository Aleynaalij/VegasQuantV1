// Run with the UI smoke stub and app on port 3100, as scripts/ui-smoke/check.mjs.
const playwrightModule = await import(process.env.PLAYWRIGHT_MODULE || "playwright");
const pw = playwrightModule.default || playwrightModule;
const base=process.env.UI_SMOKE_URL||"http://127.0.0.1:3100";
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
  await ctx.addInitScript(({uid,origin}) => {
    // Playwright runs context init scripts in every new document, including
    // the deliberately unloaded about:blank transition. Only the app's own
    // top-level document may receive the synthetic sign-in/welcome fixture.
    if(window.top!==window||location.origin!==origin)return;
    sessionStorage.setItem("vq-prompt-shown","fixture");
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
          user_metadata: {vq_welcome_version:1},
          created_at: "2026-10-01T00:00:00Z",
        },
      }),
    );
  }, {uid,origin:new URL(base).origin});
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
        user_id:uid,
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
  await ctx.route("**/rest/v1/rpc/membership_status",r=>r.fulfill({json:{allowed:true,admin:false,admin_account:false,member_code:"SAMPLE"}}));
  await ctx.route("**/rest/v1/rpc/age_verification_status",r=>r.fulfill({json:{required:true,verified:true,state:"verified",version:1,retry_after:null}}));
  const originalRows=rows.map(n=>({...n}));
  // 154 unread and a read row: clear must cover records beyond the first 40.
  for(let i=0;i<153;i++)rows.push({...rows[1],id:`00000000-0000-4000-8000-${String(i+100).padStart(12,"0")}`,
    actor_name:"Fixture older activity",actor_names:["Fixture older activity"],event_count:1,
    updated_at:new Date(Date.now()-60000*(i+1)).toISOString(),read_at:i===152?new Date().toISOString():null});
  const snapshots=new Map(),dismissCalls=[];let sequence=0,failNext=false,expireNext=false,arriveOnClear=false,zeroRace=false,foreignPage=false,capPage=false,readMode="v1",legacyCalls=0,unexpectedV1=[],legacyWrites=0;
  const versionKey=n=>n.updated_at+":"+n.event_count;
  const counts=()=>({unread:rows.filter(n=>!n.read_at).length,unviewed:rows.filter(n=>!n.viewed_at).length,messages:0});
  await ctx.route("**/rest/v1/rpc/notification_drawer_counts_v1",r=>readMode==="v1"?r.fulfill({json:counts()}):r.fulfill({status:readMode==="missing"?404:403,json:{code:readMode==="missing"?"PGRST202":"42501",message:"synthetic unavailable"}}));
  await ctx.route("**/rest/v1/rpc/notification_counts",r=>{legacyCalls++;return r.fulfill({json:counts()})});
  await ctx.route("**/rest/v1/rpc/notification_inbox",r=>r.fulfill({json:{items:rows.slice(0,40),snapshot_at:new Date().toISOString()}}));
  await ctx.route("**/rest/v1/rpc/notification_action",r=>{legacyWrites++;return r.fulfill({status:403,json:{message:"legacy mutation forbidden in drawer"}})});
  await ctx.route("**/rest/v1/rpc/notification_drawer_page_v1",r=>{
    if(readMode!=="v1"){unexpectedV1.push({mode:readMode,kind:"page",params:r.request().postDataJSON()});return r.fulfill({status:403,json:{code:"42501",message:"unexpected v1 page/action"}})}
    if(capPage)return r.fulfill({status:400,json:{message:"Notification refresh limit reached"}});
    const p=r.request().postDataJSON();
    const exact=new Map(rows.map(n=>[n.id,versionKey(n)]));
    const reuse=[...snapshots].find(([,s])=>s.map.size===exact.size&&[...exact].every(([id,v])=>s.map.get(id)===v));
    const token=p.p_token||reuse?.[0]||`00000000-0000-4000-8000-${String(++sequence+10000).padStart(12,"0")}`;
    if(!p.p_token&&!reuse)snapshots.set(token,{map:exact,at:new Date().toISOString()});
    const snap=snapshots.get(token);
    if(!snap)return r.fulfill({status:400,json:{message:"Notification snapshot expired"}});
    const visible=rows.filter(n=>snap.map.get(n.id)===versionKey(n)).sort((a,b)=>b.updated_at.localeCompare(a.updated_at)||b.id.localeCompare(a.id))
      .filter(n=>!p.p_before||n.updated_at<p.p_before||(n.updated_at===p.p_before&&n.id<p.p_id));
    return r.fulfill({json:{items:foreignPage?[{...visible[0],recipient_id:"00000000-0000-4000-8000-000000000002"}]:visible.slice(0,40),snapshot:token,snapshot_at:snap.at,counts:counts()}});
  });
  await ctx.route("**/rest/v1/rpc/notification_drawer_dismiss_v1",r=>{
    if(readMode!=="v1"){unexpectedV1.push({mode:readMode,kind:"dismiss",params:r.request().postDataJSON()});return r.fulfill({status:403,json:{code:"42501",message:"unexpected v1 page/action"}})}
    const p=r.request().postDataJSON();dismissCalls.push(p);
    if(failNext){failNext=false;return r.fulfill({status:500,json:{message:"synthetic failure"}})}
    if(p.p_snapshot&&expireNext){expireNext=false;snapshots.delete(p.p_snapshot);return r.fulfill({status:400,json:{message:"Notification snapshot expired"}})}
    if(p.p_id&&zeroRace){zeroRace=false;const fresh=rows.find(n=>n.id===p.p_id);if(fresh)fresh.event_count++;return r.fulfill({json:{dismissed:0,counts:counts()}})}
    if(p.p_snapshot&&arriveOnClear){
      arriveOnClear=false;
      const old=rows.find(n=>n.id===originalRows[0].id);
      if(old)old.event_count++;
      rows.push({...originalRows[1],id:"00000000-0000-4000-8000-000000009999",actor_name:"New event",actor_names:["New event"],event_count:1});
    }
    const snapshot=p.p_snapshot?snapshots.get(p.p_snapshot)?.map:null;
    const oldLength=rows.length;
    rows=rows.filter(n=>p.p_id?!(n.id===p.p_id&&n.updated_at===p.p_version&&n.event_count===p.p_event_count):snapshot?.get(n.id)!==versionKey(n));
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
  await page.goto(new URL("/notifications",base).href, {
    waitUntil: "networkidle",
  });
  // Fixture itself acknowledges welcome; never hide a product dialog to force a passing click.
  await page.waitForTimeout(1000);
  assert.equal(await page.locator("dialog[open]").count(),0,"unexpected onboarding or other modal blocks drawer");
  await page.addStyleTag({ content: "nextjs-portal {display:none!important}" });
  await page.getByText("John, Sarah and 27 others liked your post.",{exact:true}).waitFor();
  const bell=page.getByRole("button",{name:"Notifications · 154 unread",exact:true}).first();
  await bell.waitFor();
  assert.equal(await bell.getByText("99+",{exact:true}).count(),1);
  assert.equal(await page.getByRole("searchbox",{name:"Search notifications"}).count(),0);
  await bell.click();
  const drawer=page.getByRole("dialog",{name:"Notifications"});
  await drawer.waitFor();
  assert.equal(await drawer.getByRole("searchbox").count(),0);
  assert.equal(await drawer.getByRole("combobox").count(),0);
  assert.equal(await drawer.getByRole("button",{name:"Refresh",exact:true}).count(),0);
  assert.equal(await drawer.getByRole("button",{name:/Mark unread|Mark all read|Unread only/}).count(),0);
  await drawer.getByText("John, Sarah and 27 others liked your post.",{exact:true}).waitFor();
  assert.equal(await drawer.locator(".vq-notify-list li").count(),40);
  failNext=true;
  await drawer.getByRole("button",{name:"Dismiss John, Sarah and 27 others liked your post."}).click();
  await drawer.getByRole("alert").waitFor();
  await drawer.getByText("John, Sarah and 27 others liked your post.",{exact:true}).waitFor();
  assert.equal(rows.length,155);
  expireNext=true;
  await drawer.getByRole("button",{name:"Clear all",exact:true}).click();
  await drawer.getByText(/Activity snapshot expired/).waitFor();
  assert.equal(rows.length,155);
  await drawer.getByRole("button",{name:"Retry",exact:true}).click();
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
  await page.getByRole("button",{name:"Notifications · 1 unread",exact:true}).first().waitFor();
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
  zeroRace=true;
  const finalDrawer=page.getByRole("dialog",{name:"Notifications"});
  const exactComment=(eventCount)=>`Sarah · ${eventCount} comments. commented on your post: This is awesome!, unread`;
  const assertReceipt=(eventCount)=>assert.deepEqual(dismissCalls.at(-1),{
    p_id:originalRows[0].id,p_version:originalRows[0].updated_at,p_event_count:eventCount,p_snapshot:null
  });
  await finalDrawer.getByRole("button",{name:exactComment(2),exact:true}).click();
  await finalDrawer.getByText(/Activity changed/).waitFor();
  assertReceipt(2);
  assert.match(page.url(),/\/notifications$/,"zero-dismiss race must not navigate to stale destination");
  await finalDrawer.getByRole("button",{name:exactComment(3),exact:true}).click();
  await page.waitForURL("**/community?**");
  assertReceipt(3);
  // RichText emits plain text directly beside the author <b> (not a separate text node
  // container). Assert the exact linked article and visible combined paragraph, not a
  // non-existent child element containing only the comment body.
  const destination=new URL(page.url());
  assert.equal(destination.pathname,"/community");
  assert.equal(destination.searchParams.get("sport"),"nfl");
  assert.equal(destination.searchParams.get("post"),post);
  assert.equal(destination.searchParams.get("comment"),comment);
  const target=page.locator(`#comment-${comment}.linked-comment`);
  await target.waitFor({state:"visible"});
  const body=target.locator(".zone-comment-main > p").filter({hasText:/^Sarah\s+This is awesome!$/});
  await body.waitFor({state:"visible"});
  assert.equal(await body.count(),1);
  assert.equal((await body.innerText()).replace(/\s+/g," ").trim(),"Sarah This is awesome!");
  // Wrong-recipient payload must not render even with syntactically valid counts.
  rows=[{...originalRows[0]}];foreignPage=true;
  await page.goto(new URL("/notifications",base).href,{waitUntil:"networkidle"});
  await page.getByRole("button",{name:"Notifications · 1 unread",exact:true}).first().click();
  const isolated=page.getByRole("dialog",{name:"Notifications"});
  await isolated.getByText("Couldn\x27t load notifications. Try again.").waitFor();
  assert.equal(await isolated.locator(".vq-notify-list li").count(),0);
  await isolated.getByRole("button",{name:"Close notifications"}).click();
  foreignPage=false;
  // Busy recipient hit the eight-slot cap: no destructive action on absent/old state.
  capPage=true;
  await page.getByRole("button",{name:"Notifications · 1 unread",exact:true}).first().click();
  const capped=page.getByRole("dialog",{name:"Notifications"});
  await capped.getByText(/Activity changed too often to refresh. Wait up to 10 minutes, then retry./).waitFor();
  assert.equal(await capped.getByRole("button",{name:"Clear all",exact:true}).isDisabled(),true);
  assert.equal(await capped.getByRole("button",{name:/Dismiss /}).count(),0);
  // Model the oldest snapshot expiring; a manual retry may now safely capture a fresh set.
  capPage=false;
  await capped.getByRole("button",{name:"Retry",exact:true}).click();
  const recoveredOpen=capped.getByRole("button",{name:"Sarah commented on your post: This is awesome!, unread",exact:true});
  const recoveredDismiss=capped.getByRole("button",{name:"Dismiss Sarah commented on your post: This is awesome!",exact:true});
  await recoveredOpen.waitFor({state:"visible"});
  await recoveredDismiss.waitFor({state:"visible"});
  assert.equal(await recoveredOpen.count(),1);
  assert.equal(await recoveredDismiss.count(),1);
  assert.equal(await capped.getByRole("button",{name:"Clear all",exact:true}).isEnabled(),true);
  await capped.getByRole("button",{name:"Close notifications"}).click();
  // Real mounted missing-function fallback (no destructive legacy action).
  // End the old mounted v1 page before changing the synthetic backend. Closing the
  // drawer refreshes counts, and the inline activity can still read under the old mode.
  await capped.waitFor({state:"hidden"});
  await page.goto("about:blank",{waitUntil:"domcontentloaded"});
  readMode="missing";rows=[{...originalRows[0]}];
  await page.goto(new URL("/notifications",base).href,{waitUntil:"networkidle"});
  await page.getByRole("button",{name:"Notifications · 1 unread",exact:true}).first().click();
  const legacy=page.getByRole("dialog",{name:"Notifications"});
  await legacy.getByText("Activity is read-only until the updated notification service is available.",{exact:true}).waitFor();
  const link=legacy.getByRole("link",{name:/^Sarah commented on your post: This is awesome!/});
  await link.waitFor();
  assert.equal(await link.getAttribute("href"),originalRows[0].deep_link);
  assert.equal(await legacy.getByRole("button",{name:"Clear all",exact:true}).isDisabled(),true);
  assert.equal(await legacy.getByRole("button",{name:/Dismiss /}).count(),0);
  assert.ok(legacyCalls>0);
  await legacy.getByRole("button",{name:"Close notifications"}).click();
  await legacy.waitFor({state:"hidden"});
  await page.goto("about:blank",{waitUntil:"domcontentloaded"});
  const priorCalls=legacyCalls;
  readMode="denied";
  await page.goto(new URL("/notifications",base).href,{waitUntil:"networkidle"});
  await page.getByRole("button",{name:"Notifications · reconnecting",exact:true}).first().click();
  await page.getByRole("dialog",{name:"Notifications"}).getByRole("button",{name:"Retry",exact:true}).waitFor();
  assert.equal(legacyCalls,priorCalls);
  assert.deepEqual(unexpectedV1,[],"fresh missing/denied pages never call v1 page or dismissal RPCs");
  assert.equal(legacyWrites,0);
  // Separate live revocation: a read already in flight may receive a 42501, but no
  // post-denial reads or mutations may occur and old recipient data must disappear.
  await page.goto("about:blank",{waitUntil:"domcontentloaded"});
  readMode="v1";rows=[{...originalRows[0]}];
  await page.goto(new URL("/notifications",base).href,{waitUntil:"networkidle"});
  await page.getByRole("button",{name:"Notifications · 1 unread",exact:true}).first().click();
  const revocation=page.getByRole("dialog",{name:"Notifications"});
  await revocation.getByRole("button",{name:"Sarah commented on your post: This is awesome!, unread",exact:true}).waitFor();
  const preRevocationLegacy=legacyCalls;
  readMode="denied";
  await page.evaluate(()=>window.dispatchEvent(new Event("focus")));
  await page.getByRole("button",{name:"Notifications · reconnecting",exact:true}).first().waitFor();
  await revocation.getByText(/Notification access is being checked or unavailable/).waitFor();
  assert.equal(await revocation.locator(".vq-notify-list li").count(),0);
  assert.equal(await revocation.getByRole("button",{name:"Clear all",exact:true}).isDisabled(),true);
  assert.equal(await revocation.getByRole("button",{name:/Dismiss /}).count(),0);
  assert.equal(legacyCalls,preRevocationLegacy);
  assert.ok(unexpectedV1.every(call=>call.mode==="denied"&&call.kind==="page"),JSON.stringify(unexpectedV1));
  const inFlightDeniedReads=unexpectedV1.length;
  // Retry only the count permission probe, not a v1 page or legacy fallback.
  const retryDenied=page.waitForResponse(r=>r.url().endsWith("/rest/v1/rpc/notification_drawer_counts_v1")&&r.status()===403);
  await revocation.getByRole("button",{name:"Retry",exact:true}).click();
  await retryDenied;
  await page.getByRole("button",{name:"Notifications · reconnecting",exact:true}).first().waitFor();
  assert.equal(unexpectedV1.length,inFlightDeniedReads);
  assert.equal(legacyCalls,preRevocationLegacy);
  assert.equal(legacyWrites,0);
  assert.equal(errors.length, 0, errors.join("\n"));
  await ctx.close();
}
await browser.close();
console.log(
  "PASS mobile/desktop drawer, 99+ badge, snapshot clear, new version retention, rollback, settings and exact comment deep links.",
);


