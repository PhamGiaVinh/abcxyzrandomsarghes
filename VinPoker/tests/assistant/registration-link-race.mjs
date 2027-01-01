import { spawn } from "node:child_process";
import { once } from "node:events";

export async function registrationLinkRace({sql,root,env,password,port}) {
  const club = "92000000-0000-4000-8000-000000000001";
  const uuid = /^[a-f0-9-]{36}$/;
  const tour = sql("SELECT id FROM public.tournaments WHERE name='Main TEST'").trim();
  if (!uuid.test(tour)) throw Error("missing test tournament");

  function session(name) {
    const proc = spawn("psql", [
      "-X", "-qAt", "-v", "ON_ERROR_STOP=1", "-h", "127.0.0.1", "-p", port,
      "-U", "vp_fixture", "-d", "vp_ai_00",
    ], {cwd:root, windowsHide:true, timeout:15000,
      env:{...env, PGPASSWORD:password, PGAPPNAME:name}});
    let output = "";
    proc.stdout.on("data", chunk => output += chunk);
    const done = once(proc,"close").then(([code]) => ({code, text:output.trim()}));
    return {proc,done};
  }

  for (const first of ["unlink", "confirm-rollback", "confirm"]) {
    const revokeFirst = first === "unlink";
    const rollback = first === "confirm-rollback";
    if (!revokeFirst) {
      sql(`INSERT INTO public.assistant_links(club_id,actor,bot,chat,confirmed_at)
        SELECT club_id,actor,bot,chat,now()-interval '5 seconds' FROM public.assistant_links
        WHERE bot=111 AND chat=81 AND club_id='${club}' AND revoked_at IS NOT NULL
        ORDER BY revoked_at DESC LIMIT 1`);
    }
    const [binding,actor] = sql(`SELECT id,actor FROM public.assistant_links
      WHERE bot=111 AND chat=81 AND club_id='${club}' AND revoked_at IS NULL`).trim().split("|");
    if (!uuid.test(binding) || !uuid.test(actor)) throw Error("missing active binding");
    const quote = sql(`SET ROLE service_role;
      SELECT public.assistant_register_quote('${club}',111,81,'${tour}',776,
        floor(extract(epoch FROM now()))::bigint)->>'id'`).trim();
    if (!uuid.test(quote)) throw Error("missing quote");
    const unlink = `SET ROLE authenticated; SET request.jwt.claim.sub='${actor}';
      SELECT public.assistant_unlink('${club}','${binding}');`;
    const confirm = `SET ROLE service_role;
      SELECT coalesce(public.assistant_register_confirm('${club}',111,81,'${quote}')->>'reference','denied');`;
    const leader = session("vp_link_leader"), follower = session("vp_link_follower");
    try {
      const ready = once(leader.proc.stdout,"data");
      leader.proc.stdin.write("BEGIN; " + (revokeFirst ? unlink : confirm) + "\n");
      await Promise.race([ready,leader.done.then(()=>{throw Error("leader failed");})]);
      follower.proc.stdin.end((revokeFirst ? confirm : unlink) + "\n");
      let blocked = false;
      for (let i=0; i<25 && !blocked; i++) {
        blocked = sql(`SELECT EXISTS(SELECT FROM pg_stat_activity f, pg_stat_activity l
          WHERE f.application_name='vp_link_follower' AND l.application_name='vp_link_leader'
          AND f.wait_event_type='Lock' AND l.pid=ANY(pg_blocking_pids(f.pid)))`).trim()==="t";
      }
      if (!blocked) throw Error("competing operation did not wait on first transaction");
      leader.proc.stdin.end(rollback ? "ROLLBACK;\n" : "COMMIT;\n");
      const [a,b] = await Promise.all([leader.done,follower.done]);
      const receipt = revokeFirst ? b.text : a.text;
      if (a.code !== 0 || b.code !== 0 || (revokeFirst ? a.text : b.text)!=="t" ||
          (revokeFirst ? receipt!=="denied" : !/^VINREG[A-Z0-9]{8}$/.test(receipt))) {
        throw Error("unexpected registration or unlink result");
      }
      if (sql(confirm).trim()!=="denied") throw Error("revoked receipt disclosed");
      const state = sql(`SELECT l.revoked_at IS NOT NULL,q.expires_at>now(),
          (SELECT count(*) FROM public.tournament_registrations WHERE tournament_id=q.tournament_id),
          q.registration_id IS NULL,coalesce(r.reference_code,'none')
        FROM public.assistant_registration_quotes q JOIN public.assistant_links l ON l.id=q.binding
        LEFT JOIN public.tournament_registrations r ON r.id=q.registration_id AND r.player_id=l.actor
          AND r.tournament_id=q.tournament_id AND r.club_id=l.club_id AND r.status='pending'
        WHERE q.id='${quote}' AND q.binding='${binding}' AND q.tournament_id='${tour}'`).trim();
      if (state !== (revokeFirst || rollback ? "t|t|0|t|none" : "t|t|1|f|"+receipt)) throw Error("receipt mismatch");
      console.log("PASS observed lock and revoked replay denial, first operation:",first);
    } finally {
      for (const {proc} of [leader,follower]) if (!proc.stdin.writableEnded) proc.stdin.end("ROLLBACK;\n");
      await Promise.all([leader.done,follower.done]);
    }
  }
}
