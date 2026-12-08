import { createDigestAiHandler } from "./handler.ts";

Deno.serve(createDigestAiHandler({ env: {
  supabaseUrl: Deno.env.get("SUPABASE_URL") ?? "",
  supabaseAnonKey: Deno.env.get("SUPABASE_ANON_KEY") ?? "",
  supabaseServiceRoleKey: Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "",
  geminiApiKey: Deno.env.get("GEMINI_API_KEY") ?? "",
  modelId: Deno.env.get("OWNER_DAILY_DIGEST_MODEL") ?? "",
} }));
