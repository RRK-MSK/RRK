import { NextResponse } from "next/server";

import { getTelegramBotTokens, readTelegramWebAppUser } from "@/lib/telegram-bot";
import { upsertTelegramSubscriber } from "@/lib/telegram-subscribers";

export async function POST(request: Request) {
  let initData = "";

  try {
    const body = (await request.json()) as { initData?: unknown };
    initData = typeof body?.initData === "string" ? body.initData : "";
  } catch {
    return NextResponse.json({ ok: false }, { status: 400 });
  }

  if (!initData || initData.length > 8000) {
    return NextResponse.json({ ok: false }, { status: 400 });
  }

  const user = readTelegramWebAppUser(initData, getTelegramBotTokens());
  if (!user) {
    return NextResponse.json({ ok: false }, { status: 401 });
  }

  await upsertTelegramSubscriber({
    chatId: user.id,
    username: user.username,
    firstName: user.firstName,
    lastName: user.lastName,
    languageCode: user.languageCode,
    source: "mini_app",
    isBlocked: false,
  });

  return NextResponse.json({ ok: true });
}
