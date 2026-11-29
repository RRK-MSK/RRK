import { NextResponse } from "next/server";

import { getUserBotToken } from "@/lib/telegram-bot";
import { handleTelegramUpdate } from "@/lib/telegram-updates";

export async function GET() {
  const token = getUserBotToken();
  if (!token) return NextResponse.json({ status: "No token" });

  try {
    const res = await fetch(`https://api.telegram.org/bot${token}/getWebhookInfo`);
    const data = await res.json();
    return NextResponse.json({ status: "Telegram webhook is running", webhookInfo: data });
  } catch (e) {
    return NextResponse.json({ status: "Telegram webhook is running", error: String(e) });
  }
}

export async function POST(request: Request) {
  const secret = process.env.TELEGRAM_WEBHOOK_SECRET?.trim();
  if (secret && request.headers.get("x-telegram-bot-api-secret-token") !== secret) {
    return NextResponse.json({ ok: false }, { status: 401 });
  }

  try {
    const update = await request.json();
    await handleTelegramUpdate(update ?? {});
    return NextResponse.json({ ok: true });
  } catch (error) {
    console.error("Telegram webhook error:", error);
    return NextResponse.json({ error: "Internal Server Error" }, { status: 500 });
  }
}
