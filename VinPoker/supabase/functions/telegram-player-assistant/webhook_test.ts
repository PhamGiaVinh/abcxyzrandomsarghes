import { Bot } from "grammy";
import { createCustomerWebhook, type ReplyJob } from "./webhook.ts";

function harness(
  campaignResponse?: (
    chat: number,
    parent: number,
    reply: number,
  ) => Promise<void>,
  campaignTrackingEnabled = () => true,
) {
  const bot = new Bot("offline-test", {
    botInfo: {
      id: 117,
      is_bot: true,
      first_name: "Test",
      username: "fixture_bot",
      can_join_groups: false,
      can_read_all_group_messages: false,
      supports_inline_queries: false,
      can_connect_to_business: false,
      has_main_web_app: false,
    },
  });
  const jobs = new Map<string, ReplyJob>();
  let busy = false;
  let withdrawn = false;
  let reads = 0;
  const handle = createCustomerWebhook({
    bot,
    campaignResponse,
    campaignTrackingEnabled,
    clubId: "A",
    secret: "test-only",
    now: () => 100,
    readContext: () => Promise.resolve({id:"info",version:2}),
    loadArticles: (clubId) =>
      Promise.resolve(
        withdrawn && reads++ > 0 ? [] : [{
          id: "info",
          clubId,
          topic: "policy",
          locale: "en",
          version: 2,
          visibility: "public",
          approvedAt: 10,
          validFrom: 50,
          validUntil: 150,
          questions: ["Hours?"],
          answer: "Open at noon",
        }],
      ),
    enqueueOnce: (job) => {
      if (busy) return Promise.reject(Error("storage unavailable"));
      if (!jobs.has(job.key)) jobs.set(job.key, job);
      return Promise.resolve();
    },
  });
  const send = (fields: Record<string, unknown> = {}, secret = "test-only") =>
    handle(
      new Request("http://localhost", {
        method: "POST",
        headers: {
          "X-Telegram-Bot-Api-Secret-Token": secret,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          update_id: 200,
          clubId: "B",
          message: {
            message_id: 31,
            date: 100,
            chat: { type: "private", id: 77 },
            from: {
              id: 77,
              is_bot: false,
              first_name: "Test",
              language_code: "en-US",
            },
            text: "Hours?",
            ...fields,
          },
        }),
      }),
    );
  return {
    withdrawAfterRead() {
      withdrawn = true;
    },
    jobs,
    send,
    fail(value: boolean) {
      busy = value;
    },
  };
}

Deno.test("a partial public reply retains attribution and staff offer on retry", async () => {
  const { jobs, send } = harness();
  const message = { text: "Hours. Where is the shuttle!" };
  const responses = await Promise.all([send(message), send(message)]);
  const [job] = jobs.values();
  if (responses.some(r => !r.ok) || jobs.size !== 1 || !job.needsStaff ||
    !job.text.startsWith("Open at noon\n\n") || job.sources.length !== 1 ||
    job.sources[0].id !== "info" || JSON.stringify(job).includes("shuttle")) {
    throw Error("lost partial answer or retained original question");
  }
});

Deno.test("private Telegram retries queue one attributable reply, never an API call", async () => {
  const { jobs, send } = harness();
  const responses = await Promise.all([send(), send()]);
  if (responses.some((r) => !r.ok) || jobs.size !== 1) {
    throw Error("wrong delivery count");
  }
  const [job] = jobs.values();
  if (
    job.standalone !== true || job.key !== "117:200" || job.clubId !== "A" || job.chatId !== 77 ||
    job.text !== "Open at noon" ||
    job.sources[0]?.version !== 2 || job.needsStaff ||
    JSON.stringify(job).includes("Hours?")
  ) throw Error("invalid reply");
});
Deno.test("threaded answer never opens another standalone request", async () => {
  const { jobs, send } = harness();
  const response = await send({
    reply_to_message: {
      message_id: 30,
      from: { id: 117, is_bot: true },
      chat: { id: 77, type: "private" },
    },
  });
  if (!response.ok || jobs.size !== 1 || jobs.get("117:200")?.standalone) {
    throw Error("threaded request counted twice");
  }
});
Deno.test("wrong webhook, group, mismatched sender and bot messages never queue", async () => {
  const { jobs, send } = harness();
  if ((await send({}, "invalid")).status !== 403) {
    throw Error("missing verification");
  }
  await send({ chat: { id: 77, type: "group" } });
  await send({ from: { id: 78, is_bot: false } });
  await send({ from: { id: 77, is_bot: true } });
  if (jobs.size) throw Error("unsolicited response");
});
Deno.test("telegram retries after storage outage", async () => {
  const { jobs, send, fail } = harness();
  fail(true);
  if ((await send()).status !== 503) throw Error("acknowledged lost message");
  fail(false);
  if (!(await send()).ok || jobs.size !== 1) throw Error("retry failed");
});

Deno.test("withdrawn FAQ during selection cannot enter the queue", async () => {
  const { send, jobs, withdrawAfterRead } = harness();
  withdrawAfterRead();
  await send();
  const job = jobs.get("117:200");
  if (!job?.needsStaff || job.sources.length || job.text.includes("noon")) {
    throw Error("stale answer");
  }
});
Deno.test("campaign analytics is scoped to a direct private reply and cannot block support", async () => {
  const calls: number[][] = [];
  const { send, jobs } = harness((...args) => {
    calls.push(args);
    return Promise.reject(Error("offline"));
  });
  const parent = {
    message_id: 25,
    chat: { type: "private", id: 77 },
    from: { id: 117, is_bot: true },
    has_protected_content: true,
  };
  await send({ reply_to_message: { ...parent, has_protected_content: false } });
  await send({ reply_to_message: { ...parent, forward_origin: { type: "user" } } });
  await send({ reply_to_message: { ...parent, from: { id: 117, is_bot: false } } });
  const off = harness((...args) => {
    calls.push(args);
    return Promise.resolve();
  }, () => false);
  if (!(await off.send({ reply_to_message: parent })).ok || off.jobs.size !== 1) {
    throw Error("disabled marketing blocked customer support");
  }
  await send({ reply_to_message: { ...parent, from: { id: 118 } } });
  await send({
    reply_to_message: { ...parent, chat: { type: "private", id: 78 } },
  });
  jobs.clear();
  const response = await send({ reply_to_message: parent });
  if (
    !response.ok || jobs.size !== 1 || JSON.stringify(calls) !== "[[77,25,31]]"
  ) throw Error("attribution");
});

Deno.test("only direct same-source protected replies carry a parent and child message pair",async()=>{
  const parent={message_id:30,from:{id:117,is_bot:true},chat:{id:77,type:"private"},has_protected_content:true};
  for(const patch of [{},{message_id:31},{forward_origin:{type:"user"}},{has_protected_content:false},
    {chat:{id:78,type:"private"}},{from:{id:118,is_bot:true}}]){
    const {jobs,send}=harness();
    await send({reply_to_message:{...parent,...patch}});
    const pair=jobs.get("117:200")?.thread;
    if(Object.keys(patch).length ? !!pair : pair?.parent!==30 || pair.message!==31)throw Error("thread evidence");
  }
});
