import { createClubTransport } from "./clubTransport.ts";
import { botTools, permits, readBotStops } from "./toolRegistry.ts";

const customer = { channel: "customer", club: "club-A", bot: 20 } as const;
const owner = { channel: "owner", club: "club-A", bot: 21, customerBot: 20 } as const;
const guest = { p_club: "club-A", p_bot: 20, p_chat: 44 };
const quote = crypto.randomUUID();

Deno.test("journey history uses the private lookup gate and follows the list stop",()=>{
  const target=new URL("http://localhost/rest/v1/rpc/assistant_journey_older");
  const init={method:"POST",body:JSON.stringify({...guest,p_sent:123,p_journey:quote})};
  const pausedTools=readBotStops(k=>k==="VP_AI_PAUSED_TOOLS"?"journey_recent":undefined,"club-A");
  if(!pausedTools || !permits(customer,target,init) || permits({...customer,pausedTools},target,init) ||
    permits(owner,target,init) || permits(customer,target,{...init,body:JSON.stringify({...guest,p_sent:123})}))
    throw Error("journey history gate");
});

Deno.test("only declared customer tools can confirm orders, managerial approval stays on the web", () => {
  const tools = botTools();
  if (tools.length !== 68 || tools.filter(t => t.channel === "owner").length !== 5) {
    throw Error("review changed bot surface");
  }
  for (const tool of tools) {
    if (!tool.event || !tool.version || !tool.disclosure || !tool.gate) throw Error(tool.name);
    if (tool.level === 0 && (tool.mode !== "read" || tool.role !== "public")) throw Error(tool.name);
    if (tool.level === 3 && (tool.role !== "player" || tool.scope !== "chat" ||
      tool.mode !== "execute" || !tool.keys.length)) throw Error(tool.name);
    if (tool.level === 4 && (!tool.name.startsWith("private_") || tool.gate !== "approval" ||
      tool.role !== "campaign")) throw Error(tool.name);
  }
  const url = (name: string) => new URL("https://fixture.invalid/rest/v1/rpc/assistant_" + name);
  for (const name of ["register_confirm", "reentry_confirm", "fnb_confirm"]) {
    const init = (p_quote: unknown) => ({method: "POST", body: JSON.stringify({ ...guest, p_quote })});
    if (!permits(customer, url(name), init(quote))) throw Error(name);
    for (const invalid of ["", " ", 3, null, "old", {}]) {
      if (permits(customer, url(name), init(invalid))) throw Error(name);
    }
  }
});

Deno.test("one paused order tool also stops bundle confirmation and preserves unrelated reads", () => {
  const pause = (names: string) => readBotStops(
    key => key === "VP_AI_PAUSED_TOOLS" ? names : undefined, customer.club,
  );
  const pausedTools = pause("register_confirm, private_authorize, owner_finish, settle_model");
  if (!pausedTools) throw Error("valid policy disabled all tools");
  for (const name of ["owner_claim", "private_claim", "private_claim_due", "reserve_model"]) {
    if (!pausedTools.has(name)) throw Error(name);
  }
  for (const [tool, expected] of Object.entries({
    register_confirm: false, bundle_confirm: false, bundle_status: true,
    journey_status: true, bundle_cancel: true, fnb_confirm: true,
  })) {
    const target = new URL("https://fixture.invalid/rest/v1/rpc/assistant_" + tool);
    const key = tool.startsWith("journey_") || tool.startsWith("bundle_") ? "p_journey" : "p_quote";
    const init = { method: "POST", body: JSON.stringify({ ...guest, [key]: quote }) };
    if (permits({ ...customer, pausedTools }, target, init) !== expected ||
      !permits(customer, target, init)) throw Error(tool);
  }
});

Deno.test("transport binds each request to the configured club, role and confirmation", async () => {
  const observed: string[] = [];
  const original = globalThis.fetch;
  globalThis.fetch = (url) => {
    observed.push(String(url));
    return Promise.resolve(Response.json(null));
  };
  const post = (name: string, data: object, actor: typeof customer | typeof owner = customer) =>
    createClubTransport("https://fixture.invalid", "fixture", actor)(
      "/rest/v1/rpc/assistant_" + name,
      { method: "POST", body: JSON.stringify(data) },
    );
  async function reject(work: Promise<Response>) {
    try {
      await work;
    } catch (error) {
      if (error instanceof Error && error.message === "unexpected server route") return;
      throw error;
    }
    throw Error("missing tool policy rejection");
  }
  try {
    await reject(post("read_faq", { p_club: "club-B" }));
    await reject(post("ticket", { ...guest, p_bot: 21, p_reference: quote }));
    await reject(post("pair", { ...guest, p_chat: 0, p_token: "TEST" }));
    await reject(post("queue_reply", { p_club: "club-A", p_key: "21:1", p_chat: 44 }));
    for (const name of ["register_confirm", "reentry_confirm", "fnb_confirm", "bundle_confirm",
      "journey_confirm", "keep_journey", "arrival_confirm", "service_cancel_request"]) {
      await reject(post(name, guest));
    }
    const auth = { ...guest, p_bot: 21, p_attempt: quote, p_customer_bot: 20, p_day: "2026-12-28", p_revision: 1 };
    await reject(post("owner_authorize", { ...auth, p_customer_bot: 22 }, owner));
    await reject(post("owner_authorize", auth));
    await reject(post("register_confirm", { ...guest, p_bot: 21, p_quote: quote }, owner));
    await reject(post("private_authorize", guest));
    await reject(post("undeclared", guest));
    const read = createClubTransport("https://fixture.invalid", "fixture", customer);
    await reject(read("/rest/v1/tournaments?club_id=eq.club-B", { method: "GET" }));
    if (observed.length) throw Error("unexpected request before authorization");
    await post("register_confirm", { ...guest, p_quote: quote });
    await post("owner_authorize", auth, owner);
    await post("read_faq", { p_club: "club-A" });
    if (observed.join(",") !== ["register_confirm", "owner_authorize", "read_faq"]
      .map((name) => "https://fixture.invalid/rest/v1/rpc/assistant_" + name).join(",")) {
      throw Error("missing expected operations");
    }
  } finally {
    globalThis.fetch = original;
  }
});
