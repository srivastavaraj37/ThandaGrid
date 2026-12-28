// Messages from our bot to the team's Telegram chat.
import "server-only";

/** true when Telegram accepted the message. Plain text on purpose: what visitors typed is never read as formatting. */
export async function tellTeam(text: string): Promise<boolean> {
  const token = process.env.TELEGRAM_BOT_TOKEN;
  const chat = process.env.TELEGRAM_CHAT_ID;
  if (!token || !chat) {
    console.warn("Telegram is not set up, the message is only in the database");
    return false;
  }
  // The address contains the bot's token, so it must never be logged.
  const res = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ chat_id: chat, text, link_preview_options: { is_disabled: true } }),
    signal: AbortSignal.timeout(10_000),
  });
  if (!res.ok) console.error(`Telegram refused the message, status ${res.status}`);
  return res.ok;
}
