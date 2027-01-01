// Player self-register a tournament: creates a tournament_registration row and returns CLB bank info
// for the player to transfer the buy-in (+ optional platform fixed fee).
import { createClient } from "npm:@supabase/supabase-js@2.105.4";

import { retryFetch } from "../_shared/retry.ts";
import { parseBody, z } from "../_shared/validate.ts";
const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const BodySchema = z.object({ tournament_id: z.string().uuid(),
  registration_protocol: z.literal("v04").optional(), request_id: z.string().uuid().optional(),
}).refine(body => body.registration_protocol !== "v04" || !!body.request_id, { message: "V04 request identity required" });
const money = z.number().nonnegative().refine(Number.isSafeInteger);
const intentResponse = z.object({
  ok: z.literal(true), workflow: z.literal("v04_funding_v2"), intent_id: z.string().uuid(),
  club_id: z.string().uuid(), tournament_id: z.string().uuid(), player_id: z.string().uuid(),
  reference_code: z.string().regex(/^VINQ[0-9A-F]{12}$/), quote_hash: z.string().regex(/^[0-9a-f]{32}$/),
  quote: z.object({version:z.literal("v04-quote-v1"),buy_in:money,rake:money,service_fee:money,
    platform_fee:z.literal(0),maximum_total:money,discounted_total:money})
    .refine(q => q.buy_in > 0 && q.maximum_total === q.buy_in + q.rake + q.service_fee
      && q.discounted_total === q.buy_in + q.service_fee),
  status:z.enum(["open","funding","committed","needs_review","cancelled"]),
  expires_at:z.string().refine(v => Number.isFinite(Date.parse(v))),accepted:z.boolean(),
  received:money,applied:money,unallocated:money,returned_unallocated_amount:money,net_received:money,
  registration_id:z.string().uuid().nullable(),registration_status:z.string().nullable(),
  free_rake_awarded:z.boolean(),refund_status:z.string().nullable(),refunded_amount:money,net_applied:money,
  admission_state:z.enum(["not_committed","committed"]),
}).refine(v => v.received - v.applied - v.returned_unallocated_amount === v.unallocated
  && v.received - v.returned_unallocated_amount - v.refunded_amount === v.net_received
  && v.applied - v.refunded_amount === v.net_applied);

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });
  try {
    const authHeader = req.headers.get("Authorization");
    if (!authHeader) return j({ error: "Missing auth" }, 401);

    const userClient = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_ANON_KEY")!,
      { global: { headers: { Authorization: authHeader }, fetch: retryFetch } },
    );
    const token = authHeader.replace(/^Bearer\s+/i, "");
    const { data: userData, error: cErr } = await userClient.auth.getUser(token);
    if (cErr || !userData?.user?.id) return j({ error: "Invalid token" }, 401);
    const uid = userData.user.id;

    const parsed = await parseBody(req, BodySchema, corsHeaders);
    if (!parsed.ok) return parsed.response;
    const body = parsed.data;

    const admin = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
    );

    // Tournament + club
    const { data: tour, error: tErr } = await admin
      .from("tournaments")
      .select("id, name, buy_in, start_time, status, club_id, rake_amount, free_rake_enabled, free_rake_slots, free_rake_used")
      .eq("id", body.tournament_id)
      .maybeSingle();
    if (tErr || !tour) return j({ error: "Tournament not found" }, 404);
    if (!tour.club_id) return j({ error: "Tournament has no club" }, 400);
    const clubId = tour.club_id;
    const { data: tourSetting, error: tourSettingError } = await admin.from("cashier_tour_settings")
      .select("enabled").eq("club_id", tour.club_id).maybeSingle();
    if (tourSettingError) return j({ error: "Payment configuration unavailable" }, 500);
    // A V2 transfer QR must point at the exact account the SePay worker pulls.
    // Without an active SePay config, registration is still valid for counter cash.
    // Disabled clubs retain the existing account selection and platform fallback.
    let bank: any = null;
    async function cashierBank(): Promise<any> {
      let bank: any = null;
      const { data: paymentConfig, error: configError } = await admin.from("club_payment_config")
        .select("master_account_number").eq("club_id", clubId)
        .eq("is_active", true).not("api_token_vault_key", "is", null).maybeSingle();
      if (configError) return j({ error: "Payment configuration unavailable" }, 500);
      if (paymentConfig) {
        if (!paymentConfig.master_account_number) return j({ error: "SePay master account missing" }, 500);
        const { data: accounts, error: accountError } = await admin.from("platform_bank_accounts")
          .select("id, club_id, bank_name, account_number, account_holder, qr_code_url")
          .eq("is_active", true).eq("account_number", paymentConfig.master_account_number);
        if (accountError) return j({ error: "Club bank account unavailable" }, 500);
        if (accounts?.length !== 1 || accounts[0].club_id !== clubId) {
          return j({ error: "SePay master account is not exclusive to this club" }, 500);
        }
        bank = accounts[0];
      }
      return bank;
    }
    if (tourSetting?.enabled) {
      const selected = await cashierBank();
      if (selected instanceof Response) return selected;
      bank = selected;
    } else {
      const { data: clubBank } = await admin.from("platform_bank_accounts")
        .select("id, bank_name, account_number, account_holder, qr_code_url")
        .eq("is_active", true).eq("club_id", tour.club_id)
        .order("created_at", { ascending: false }).limit(1).maybeSingle();
      bank = clubBank;
      if (!bank) {
        const { data: fallbackBank } = await admin.from("platform_bank_accounts")
          .select("id, bank_name, account_number, account_holder, qr_code_url")
          .eq("is_active", true).is("club_id", null)
          .order("created_at", { ascending: false }).limit(1).maybeSingle();
        bank = fallbackBank;
      }
    }
    if (!bank && !tourSetting?.enabled) return j({ error: "CLB chưa cấu hình tài khoản nhận tiền." }, 400);

    // bank_bin (VietQR acquirer BIN) — GUARDED separate select so this fn is safe to deploy whether or
    // not the Stage-2 `bank_bin` column has been applied yet (absent → null → the app falls back to the
    // free-text bank-name map). Mirrors the service_fee_amount guard pattern below.
    let bankBin: string | null = null;
    if (bank) {
      const { data: bb, error: bbErr } = await admin
        .from("platform_bank_accounts")
        .select("bank_bin")
        .eq("id", bank.id)
        .maybeSingle();
      if (!bbErr && bb) bankBin = (bb as { bank_bin?: string | null }).bank_bin ?? null;
    }

    // One server transaction owns idempotency, the exact price and free-rake slot.
    const { data: registration, error: regError } = await admin.rpc("cashier_route_app_registration_v2", {
      p_tournament_id: tour.id,
      p_player_id: uid,
      p_expected_cashier_enabled: tourSetting?.enabled === true,
    });
    if (regError?.code === "23514" && regError.message === "multi_day_rules_required_before_registration") {
      return j({ error: "Main Event chưa khóa rules. Vui lòng liên hệ Floor trước khi đăng ký.", code: "MAIN_EVENT_RULES_NOT_READY" }, 409);
    }
    if (regError) return j({ error: "Registration unavailable" }, 500);
    if (registration?.error === "registration_mode_changed") {
      return j({ error: "Cấu hình thanh toán vừa thay đổi. Vui lòng mở lại đăng ký để kiểm tra.", code: "REGISTRATION_MODE_CHANGED" }, 409);
    }
    // Server mode remains authoritative across a concurrent setting change.
    // A priced promise or intent must not inherit the legacy fallback account.
    if (!tourSetting?.enabled && (registration?.registration_mode === "cashier"
      || registration?.error === "intent_workflow_required")) {
      const selected = await cashierBank();
      if (selected instanceof Response) return selected;
      bank = selected;
      bankBin = null;
      if (bank) {
        const { data: bb, error: bbErr } = await admin.from("platform_bank_accounts")
          .select("bank_bin").eq("id", bank.id).maybeSingle();
        if (!bbErr && bb) bankBin = bb.bank_bin ?? null;
      }
    }
    if (registration?.ok === false && registration.error === "intent_workflow_required") {
      if (body.registration_protocol !== "v04" || !body.request_id) {
        return j({ error: "Update the registration client before continuing.", code: "INTENT_PROTOCOL_REQUIRED" }, 409);
      }
      // Caller-bound JWT, never the service client's uid or a client-supplied player.
      // Quote creation is not acceptance, payment, seat assignment or a notice.
      const { data, error } = await userClient.rpc("cashier_create_buyin_intent_v2", {
        p_tournament_id: tour.id, p_request_id: body.request_id,
      });
      if (error) return j({ error: "Registration intent unavailable" }, 500);
      if (data?.ok === false) return j({ error: data.error ?? "Registration intent unavailable" }, 409);
      const parsedIntent = intentResponse.safeParse(data);
      if (!parsedIntent.success || parsedIntent.data.player_id !== uid
        || parsedIntent.data.tournament_id !== tour.id || parsedIntent.data.club_id !== tour.club_id) {
        return j({ error: "Registration intent unavailable" }, 500);
      }
      return j({ success: true, kind: "buyin_intent", protocol: "v04", intent: parsedIntent.data,
        bank_name: bank?.bank_name ?? null, account_number: bank?.account_number ?? null,
        account_holder: bank?.account_holder ?? null, qr_code_url: bank?.qr_code_url ?? null, bank_bin: bankBin });
    }
    if (!registration?.ok) return j({ error: registration?.error ?? "Registration unavailable" }, 400);
    const snapshot = registration.price_snapshot as {
      buy_in?: number; rake?: number; waived_rake?: number; service_fee?: number; platform_fee?: number;
    } | null;

    if (!registration.already_registered) {
      try {
        await admin.from("notifications").insert({
          user_id: uid,
          type: "registration_confirmed",
          title: "Đăng ký giải thành công",
          body: `Bạn đã đăng ký giải "${tour.name}" thành công.`,
          data: { tournament_id: tour.id, club_id: tour.club_id },
        });
      } catch (_) {
        // Non-critical; never create a second registration to retry a notice.
      }
    }

    return j({
      success: true,
      already_registered: registration.already_registered,
      registration_id: registration.registration_id,
      status: registration.status,
      reference_code: registration.reference_code,
      total_pay: Number(registration.total_pay),
      breakdown: {
        buy_in: Number(registration.buy_in),
        club_fee: snapshot?.rake ?? null,
        service_fee: snapshot?.service_fee ?? null,
        platform_fee: Number(registration.platform_fixed_fee),
      },
      bank_name: bank?.bank_name ?? null,
      account_number: bank?.account_number ?? null,
      account_holder: bank?.account_holder ?? null,
      qr_code_url: bank?.qr_code_url ?? null,
      bank_bin: bankBin,
      transfer_proof_url: registration.transfer_proof_image_url ?? null,
      transfer_proof_submitted: registration.transfer_proof_submitted ?? false,
      committed_at: registration.committed_at,
      free_rake_applied: registration.used_free_rake ?? false,
      savings: registration.used_free_rake ? (snapshot?.waived_rake ?? null) : 0,
      price_detail_available: snapshot !== null,
    });
  } catch (e: any) {
    return j({ error: e?.message ?? "internal" }, 500);
  }
});

function j(b: unknown, status = 200) {
  return new Response(JSON.stringify(b), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });
}
