import assert from "node:assert/strict";
import { createServer } from "node:http";
import { createRequire } from "node:module";
import { test, before, after } from "node:test";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";

const api = "https://hsf-qa.example.test";
const id = "10000000-0000-4000-8000-000000000001";
const application = "20000000-0000-4000-8000-000000000002";
const project = "30000000-0000-4000-8000-000000000003";
const date = "2026-05-01T10:30:00Z";
const title = "QA tutoring";
const key = "hsf-application-updates-v1:" + id;
const launcher = '[aria-controls="communication-panel"]';
let browser, server, app, origin;

before(async () => {
  process.env.NEXT_PUBLIC_SUPABASE_URL = api;
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = "qa-public-fixture";
  const next = createRequire(new URL("../frontend/package.json", import.meta.url))("next");
  app = next({ dev: false, dir: fileURLToPath(new URL("../frontend/", import.meta.url)) });
  await app.prepare();
  server = createServer(app.getRequestHandler());
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  origin = "http://127.0.0.1:" + server.address().port;
  browser = await chromium.launch({ channel: process.env.QA_BROWSER || "chrome" });
});

after(async () => {
  await browser?.close();
  server?.closeAllConnections();
  server?.close();
  await app?.close();
});

async function fixture(t, role, path, { newOrganization = false, staff = false, reviewer = staff } = {}) {
  const user = { id, email: role + "@example.test", email_confirmed_at: date, user_metadata: { role }, app_metadata: { hsf_impact_admin: staff } };
  const session = { user, access_token: "qa-only", refresh_token: "qa", expires_at: Date.now()/1000 + 3600 };
  const context = await browser.newContext({
    viewport: { width: 375, height: 740 }, serviceWorkers: "block",
    storageState: { cookies: [], origins: [{ origin, localStorage: role ? [
      { name: "sb-hsf-qa-auth-token", value: JSON.stringify(session) },
    ] : [] }] },
  });
  context.setDefaultTimeout(5000);
  t.after(() => context.close());
  const data = { events: [], status: "approved", historyFailure: false, closed: true, staff, reviewer, queueReads: 0 };
  const conversation = {
    application_id: application, project_id: project, project_title: title,
    conversation_id: "40000000-0000-4000-8000-000000000004",
    caller_role: role === "volunteer" ? role : "owner", organization_name: "QA Center",
    application_status: "approved", unread_count: 2, can_send: true,
    last_message_body: "Test", last_message_created_at: date,
  };
  await context.routeWebSocket(/.*/, ws => ws.close());
  await context.route("**/*", route => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.origin === origin) return route.continue();
    if (url.origin !== api) return route.abort();
    const reply = (json, status = 200) => route.fulfill({ json, status, headers: { "access-control-allow-origin": "*" } });
    switch (url.pathname.split("/").at(-1)) {
      case "user": return reply(user);
      case "profiles": return reply(request.headers().accept?.includes("object") ? { role } : [{ role }]);
      case "get_project_outcome_metrics": return data.staff
        ? reply({ completed_projects: 5, responses_received: 3, useful_outcomes: 2 })
        : reply({ code: "42501" }, 403);
      case "my_organization_review_permissions": return reply({ reviewer: data.reviewer, impact: data.staff, admin: false, registration: newOrganization });
      case "my_organization_registration": return reply({ enabled: true, can_manage: !newOrganization, request: null });
      case "list_organization_requests":
        data.queueReads++;
        return reply([{ user_id: project, organization_name: "QA Center", submitted_at: date }]);
      case "get_organization_request": return reply({
        user_id: project, organization_name: "QA Center", submitted_at: date, status: data.decision ?? "pending",
        revision: 1, needs_review: !data.decision, decisions: [], organizer_name: "QA Staff", work_email: "qa@example.test",
        public_reference: "https://example.test", description: "Volunteers tutor local students.",
      });
      case "decide_organization_request":
        data.decision = request.postDataJSON().p_status;
        return reply(null);
      case "list_conversations":
      case "get_application_conversation": return reply([conversation]);
      case "applications": return reply([{ id: application, project_id: project, status: data.status, created_at: date, viewed_at: date }]);
      case "posts": return reply([{ id: project, title, status: data.closed ? "Closed" : "Active" }]);
      case "get_application_contact_email": return reply(null);
      case "list_my_application_milestones":
        return data.historyFailure ? reply({ code: "42501" }, 403) : reply(data.events);
      case "list_my_application_status_updates": {
        if (data.feedFailure) return reply({ code: "42501" }, 403);
        const cursor = request.postDataJSON().p_cursor;
        return reply({ next_cursor: String(data.events.length), events: cursor === null ? [] : data.events.slice(Number(cursor)) });
      }
      default: return reply([]);
    }
  });
  const page = await context.newPage();
  await page.goto(origin + path);
  if (role && !path.startsWith("/admin") && !path.startsWith("/staff/") && path !== "/impact") {
    await page.locator("[data-tour-offer]").getByText("Skip", { exact: true }).click();
  }
  return { page, context, data };
}

test("only new organizations are redirected to registration", async t => {
  const { page } = await fixture(t, "nonprofit", "/nonprofit/dashboard", { newOrganization: true });
  await page.getByRole("button", { name: "Submit for review" }).waitFor();
  assert.equal(new URL(page.url()).pathname, "/nonprofit/registration");
  const existing = await fixture(t, "nonprofit", "/nonprofit/dashboard");
  await existing.page.getByRole("heading", { name: "My Projects", exact: true }).first().waitFor();
  assert.equal(await existing.page.getByRole("link", { name: "Registration" }).count(), 0);
});

test("HSF staff see the checks and approve from the review queue", async t => {
  const { page, data } = await fixture(t, "nonprofit", "/nonprofit/dashboard", { staff: true });
  await page.getByRole("link", { name: "Admin site" }).click();
  await page.getByRole("heading", { name: "Staff overview" }).waitFor();
  assert.equal(await page.locator(launcher).count(), 0);
  await page.getByRole("link", { name: /Open review queue/ }).click();
  await page.getByText("Organizer authority.", { exact: true }).waitFor();
  await page.getByRole("link", { name: "QA Center" }).click();
  await page.getByText("Volunteer work.", { exact: true }).waitFor();
  page.once("dialog", dialog => dialog.accept());
  await page.getByRole("button", { name: "Save decision" }).click();
  await page.getByText(/Decision saved/).waitFor();
  assert.equal(data.decision, "approved");
  await page.getByRole("link", { name: "HSF Impact", exact: true }).click();
  await page.getByText("Confirmed useful outcomes", { exact: true }).waitFor();
  await page.getByRole("link", { name: "Back to HSF" }).click();
  await page.waitForURL(origin + "/nonprofit/dashboard");
});

test("admin routes require staff permission on direct visits, legacy links and after revocation", async t => {
  const guest = await fixture(t, null, "/admin");
  assert.equal(await guest.page.getByRole("link", { name: "Sign in" }).getAttribute("href"), "/?next=%2Fadmin");
  const ordinary = await fixture(t, "volunteer", "/volunteer/projects");
  assert.equal(await ordinary.page.getByRole("link", { name: "Admin site" }).count(), 0);
  await ordinary.page.goto(origin + "/staff/organization-review");
  await ordinary.page.getByText(/does not have access/).waitFor();
  assert.equal(ordinary.data.queueReads, 0);
  const limited = await fixture(t, "volunteer", "/admin", { reviewer: true });
  await limited.page.getByRole("link", { name: /Open review queue/ }).waitFor();
  assert.equal(await limited.page.getByText("HSF Impact").count(), 0);
  await limited.page.goto(origin + "/impact");
  await limited.page.getByText(/does not have access/).waitFor();
  const { page, data } = await fixture(t, "volunteer", "/admin/organizations", { staff: true });
  await page.getByText("QA Center").waitFor();
  data.staff = data.reviewer = false;
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await page.getByText(/does not have access/).waitFor();
  assert.equal(await page.getByText("QA Center").count(), 0);
});

for (const role of ["nonprofit", "volunteer"]) {
  test(role + " can switch between drafts and use full pages", async t => {
    const { page } = await fixture(t, role, role === "volunteer" ? "/volunteer/projects" : "/nonprofit/dashboard");
    const button = page.locator(launcher);
    await page.getByRole("button", { name: /2 unread messages/ }).click();
    const panel = page.locator("#communication-panel");
    const messages = panel.getByRole("button", { name: "Messages", exact: true });
    assert.equal(await messages.getAttribute("aria-pressed"), "true");
    await panel.getByText(title, { exact: true }).first().click();
    await page.locator("#message-draft").fill("Unsent message");
    await panel.getByRole("button", { name: "AI Assistant", exact: true }).click();
    await page.locator("#dock-help-question").fill("How do I apply?");
    await messages.click();
    assert.equal(await page.locator("#message-draft").inputValue(), "Unsent message");
    await panel.getByRole("button", { name: "AI Assistant", exact: true }).click();
    assert.equal(await page.locator("#dock-help-question").inputValue(), "How do I apply?");
    await page.keyboard.press("Escape");
    await panel.waitFor({ state: "hidden" });
    assert.equal(await button.evaluate(el => el === document.activeElement), true);
    await page.goto(origin + "/help");
    await page.locator('[aria-controls="messaging-panel"]').waitFor();
    assert.equal(await button.count(), 0);
    await page.locator("#help-question").waitFor();
    await page.goto(origin + "/messages");
    await page.locator('[aria-controls="assistant-panel"]').waitFor();
    assert.equal(await button.count(), 0);
  });
}

test("guest can open Help questions with the keyboard", async t => {
  const { page } = await fixture(t, null, "/help");
  const question = page.locator("details summary").first();
  await question.press("Enter");
  assert.equal(await question.evaluate(el => el.parentElement.open), true);
  assert.equal(await page.locator(launcher).count(), 0);
});

test("updates replace past decisions, sync dismissal and link to the correct history", async t => {
  const { page, context, data } = await fixture(t, "volunteer", "/volunteer/projects");
  const banners = '[aria-label="Application updates"] article';
  const timeline = page.locator("#application-timeline-" + application);
  await page.waitForFunction(k => localStorage.getItem(k), key);
  assert.equal(await page.locator(banners).count(), 0);
  await page.locator('[aria-controls="application-timeline-' + application + '"]').press("Enter");
  await timeline.getByText(/project is closed/).waitFor();
  assert.match(await timeline.innerText(), /decision date isn't available/i);
  const other = await context.newPage();
  await other.goto(origin + "/volunteer/projects");
  await other.locator(launcher).waitFor();
  for (const [kind, status, text] of [
    ["viewed", "pending", "organization viewed"],
    ["decision", "approved", "was approved"],
    ["decision", "rejected", "not selected"],
    ["decision", "pending", "back under review"],
  ]) {
    const event = { kind, status, application_id: application, project_title: title,
      event_id: String(data.events.length + 1), occurred_at: "2026-05-02T10:3" + data.events.length + ":00Z" };
    data.status = status;
    data.events.push(event);
    await other.bringToFront();
    await other.evaluate(() => window.dispatchEvent(new Event("focus")));
    await page.locator(banners).getByText(new RegExp(text)).waitFor();
    assert.equal(await page.locator(banners).count(), 1);
    assert.equal(await page.locator(banners + " a").last().getAttribute("href"), "/volunteer/projects#application-" + application);
    if (status === "approved") {
      assert.equal(await page.locator(banners + " a").first().getAttribute("href"), "/messages?application=" + application);
      await page.locator(banners + " a").first().click({ trial: true });
    }
  }
  await timeline.getByText("Moved back to review").waitFor();
  await page.bringToFront();
  await page.getByRole("button", { name: "Dismiss update for " + title }).click();
  await other.locator(banners).waitFor({ state: "hidden" });
  data.historyFailure = true;
  await page.reload();
  await page.getByText(/load your full application history/).waitFor();
  assert.equal(await page.locator(banners).count(), 0);
});

test("a failed poll recovers without duplicate banners or stealing focus", async t => {
  const { page, data } = await fixture(t, "volunteer", "/volunteer/projects");
  await page.waitForFunction(k => localStorage.getItem(k), key);
  await page.locator(launcher).focus();
  const first = { event_id: "1", application_id: application, project_title: title, kind: "viewed", status: "pending" };
  data.events.push(first, first, { ...first, event_id: "2", application_id: project, project_title: "QA design" });
  data.feedFailure = true;
  const failed = page.waitForResponse(r => r.url().endsWith("list_my_application_status_updates") && r.status() === 403);
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await (await failed).finished();
  const banners = page.locator('[aria-label="Application updates"] article');
  assert.equal(await banners.count(), 0);
  data.feedFailure = false;
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await banners.nth(1).waitFor();
  assert.equal(await banners.count(), 2);
  assert.equal(await page.locator(launcher).evaluate(el => el === document.activeElement), true);
});
