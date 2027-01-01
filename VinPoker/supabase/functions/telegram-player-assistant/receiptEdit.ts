import { type Context, GrammyError } from "grammy";

// A completed transaction may outlive the quote message. Never send a second
// copy of private order details or repeat the write to recover an edit.
export async function editBookingReceipt(
  ctx: Context, text: string, lookup: string | (() => Promise<string>), enabled: () => boolean,
) {
  try {
    await ctx.editMessageText(text, { reply_markup: { inline_keyboard: [] } });
  } catch (error) {
    if (!(error instanceof GrammyError) || error.error_code !== 400) throw error;
    if (/^Bad Request: message is not modified(?::|$)/i.test(error.description)) return;
    if (!/^Bad Request: message (?:to edit not found|can't be edited)$/i.test(error.description)) {
      throw error;
    }
    if (!enabled()) return;
    const command = typeof lookup === "string" ? lookup : await lookup();
    if (enabled()) {
      await ctx.reply(command, { protect_content: true, disable_notification: true });
    }
  }
}
