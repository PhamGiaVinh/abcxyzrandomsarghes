import { assert, assertEquals } from "jsr:@std/assert@1";
Deno.test("scheduled forecast API enforces read-only actor/club and pre/post authority", async (t) => {
  const originalServe = Deno.serve, originalFetch = globalThis.fetch;
  const names = ["SUPABASE_URL", "SUPABASE_SERVICE_ROLE_KEY"],
    previous = names.map((k) => Deno.env.get(k));
  const actor = "a1940000-0000-4000-8000-000000000001",
    club = "a1940000-0000-4000-8000-000000000002",
    other = "a1940000-0000-4000-8000-000000000003";
  const encode = (x: unknown) =>
    btoa(JSON.stringify(x)).replaceAll("+", "-").replaceAll("/", "_")
      .replaceAll("=", "");
  const token = (patch: Record<string, unknown> = {}) =>
    encode({ alg: "HS256" }) + "." +
    encode({
      sub: actor,
      session_id: other,
      role: "authenticated",
      exp: Math.floor(Date.now() / 1000) + 300,
      ...patch,
    }) + ".fixture-signature";
  let handler: (req: Request) => Promise<Response>;
  Object.defineProperty(Deno, "serve", {
    configurable: true,
    value: (fn: typeof handler) => {
      handler = fn;
    },
  });
  Deno.env.set(names[0], "https://forecast-api.test");
  Deno.env.set(names[1], "local-service-fixture");
  try {
    await import("./index.ts");
    for (
      const scenario of [
        "success",
        "missing_auth",
        "missing_session",
        "expired",
        "wrong_actor",
        "forbidden",
        "foreign_club",
        "anonymous_user",
        "missing_server_session",
        "missing_server_session_sdk",
        "role_error",
        "role_malformed",
        "revoked_role",
        "revoked_auth",
        "revoked_auth_sdk",
        "auth_network",
        "source_error",
        "extra_config",
        "wrong_kind",
        "wrong_method",
      ]
    ) {
      await t.step(scenario, async () => {
        let authCalls = 0, roleCalls = 0;
        const calls: { path: string; method: string }[] = [];
        const bearer = token(
          scenario === "missing_session"
            ? { session_id: null }
            : scenario === "expired"
            ? { exp: 1 }
            : {},
        );
        globalThis.fetch = async (input, init) => {
          const request = new Request(input, init),
            u = new URL(request.url),
            path = u.pathname.split("/").at(-1)!;
          calls.push({ path, method: request.method });
          let data: unknown = [], count = 0, status = 200;
          if (u.pathname === "/auth/v1/user") {
            authCalls++;
            assertEquals(
              request.headers.get("authorization"),
              "Bearer " + bearer,
            );
            if (scenario === "auth_network") throw Error("private diagnostic");
            if (
              scenario === "missing_server_session" ||
              scenario === "missing_server_session_sdk" ||
              (scenario === "revoked_auth" ||
                  scenario === "revoked_auth_sdk") && authCalls > 1
            ) {
              return new Response(
                JSON.stringify(
                  scenario.endsWith("_sdk")
                    ? {
                      code: 403,
                      error_code: "session_not_found",
                      msg: "Session from session_id does not exist",
                    }
                    : {
                      code: "session_not_found",
                      message: "session removed",
                    },
                ),
                {
                  status: 403,
                  headers: { "content-type": "application/json" },
                },
              );
            }
            data = { id: actor, is_anonymous: scenario === "anonymous_user" };
          } else if (path === "is_club_dealer_control") {
            roleCalls++;
            assertEquals(await request.json(), {
              _user_id: actor,
              _club_id: scenario === "foreign_club" ? other : club,
            });
            if (scenario === "role_error") {
              status = 500;
              data = { message: "private SQL diagnostic" };
            } else {data = scenario === "role_malformed"
                ? null
                : !(scenario === "forbidden" || scenario === "foreign_club" ||
                  scenario === "revoked_role" && roleCalls > 1);}
          } else if (path === "_dealer_scheduled_pool_enabled") data = false;
          else if (path === "app_settings") {
            data = [{ value: false }];
            count = 1;
          } else if (path === "dealers" && scenario === "source_error") {
            status = 500;
            data = { message: "private SQL diagnostic" };
          } else if (
            ![
              "swing_config",
              "get_dealer_operational_tables_v1",
              "dealer_rotation_schedule",
              "dealers",
              "dealer_schedule_runs",
            ].includes(path)
          ) throw Error("Unexpected source " + path);
          return new Response(JSON.stringify(data), {
            status,
            headers: {
              "content-type": "application/json",
              "content-range": count ? "0-0/" + count : "*/0",
            },
          });
        };
        const body: Record<string, unknown> = {
          kind: "scheduled_rotation_forecast_v1",
          expected_actor_id: scenario === "wrong_actor" ? other : actor,
          expected_club_id: scenario === "foreign_club" ? other : club,
          request_id: other,
        };
        if (scenario === "extra_config") body.swing_duration_minutes = 1;
        if (scenario === "wrong_kind") body.kind = "execute";
        const response = await handler!(
          new Request("https://edge.test/scheduled-rotation-forecast", {
            method: scenario === "wrong_method" ? "GET" : "POST",
            headers: {
              ...(scenario === "missing_auth"
                ? {}
                : { authorization: "Bearer " + bearer }),
              "content-type": "application/json",
            },
            ...(scenario === "wrong_method"
              ? {}
              : { body: JSON.stringify(body) }),
          }),
        );
        const expected = scenario === "success"
          ? 200
          : scenario === "wrong_method"
          ? 405
          : ["extra_config", "wrong_kind"].includes(scenario)
          ? 400
          : [
              "missing_auth",
              "missing_session",
              "expired",
              "revoked_auth",
              "revoked_auth_sdk",
              "anonymous_user",
              "missing_server_session",
              "missing_server_session_sdk",
            ]
              .includes(scenario)
          ? 401
          : ["wrong_actor", "forbidden", "revoked_role", "foreign_club"]
              .includes(scenario)
          ? 403
          : 503;
        assertEquals(response.status, expected, scenario);
        assertEquals(response.headers.get("cache-control"), "no-store");
        const result = await response.json();
        assert(
          !JSON.stringify(result).includes("private"),
          scenario + " sanitized",
        );
        if (scenario === "success") {
          assertEquals(result.requestId, other);
          assertEquals(result.actorId, actor);
          assertEquals(result.clubId, club);
          assertEquals(result.forecast.executable, false);
          assertEquals(authCalls, 2);
          assertEquals(roleCalls, 2);
        } else {assert(
            !("forecast" in result),
            "denied result must not contain projection",
          );}
        if (
          [
            "missing_auth",
            "missing_session",
            "expired",
            "extra_config",
            "wrong_kind",
            "wrong_method",
          ].includes(scenario)
        ) assertEquals(calls.length, 0, scenario + " before backend reads");
        if (
          [
            "forbidden",
            "role_error",
            "role_malformed",
            "wrong_actor",
            "foreign_club",
            "anonymous_user",
            "missing_server_session",
            "missing_server_session_sdk",
          ].includes(
            scenario,
          )
        ) {
          assert(
            !calls.some((c) => c.path === "dealers"),
            "no forecast before scope proof",
          );
        }
        assert(
          calls.every((c) =>
            c.method === "GET" ||
            [
              "is_club_dealer_control",
              "get_dealer_operational_tables_v1",
              "_dealer_scheduled_pool_enabled",
            ].includes(c.path)
          ),
          "no writes/worker RPC",
        );
      });
    }
  } finally {
    globalThis.fetch = originalFetch;
    Object.defineProperty(Deno, "serve", {
      configurable: true,
      value: originalServe,
    });
    names.forEach((k, i) =>
      previous[i] === undefined
        ? Deno.env.delete(k)
        : Deno.env.set(k, previous[i]!)
    );
  }
});
