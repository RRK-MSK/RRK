import "server-only";

import { sendTelegramText, sendTelegramWelcome } from "@/lib/telegram-bot";
import { upsertTelegramSubscriber, type SubscriberSource } from "@/lib/telegram-subscribers";

type TelegramUser = {
  id?: number;
  username?: string;
  first_name?: string;
  last_name?: string;
  language_code?: string;
};

type TelegramUpdate = {
  message?: {
    text?: string;
    chat?: { id?: number; type?: string };
    from?: TelegramUser;
  };
  my_chat_member?: {
    chat?: { id?: number; type?: string };
    from?: TelegramUser;
    new_chat_member?: { status?: string; user?: TelegramUser };
  };
};

function asChatId(value: number | undefined) {
  return typeof value === "number" && Number.isSafeInteger(value) ? value : null;
}

async function rememberUser(chatId: number, user: TelegramUser | undefined, source: SubscriberSource, isBlocked: boolean) {
  return upsertTelegramSubscriber({
    chatId,
    username: user?.username,
    firstName: user?.first_name,
    lastName: user?.last_name,
    languageCode: user?.language_code,
    source,
    isBlocked,
  });
}

export async function handleTelegramUpdate(update: TelegramUpdate) {
  const message = update.message;
  const chatId = asChatId(message?.chat?.id);

  if (message && chatId && message.chat?.type === "private") {
    const text = typeof message.text === "string" ? message.text.trim() : "";
    const command = text.split(/\s+/)[0]?.split("@")[0]?.toLowerCase() ?? "";

    if (command === "/stop" || command === "/unsubscribe") {
      const saved = await rememberUser(chatId, message.from, "message", true);
      await sendTelegramText(
        chatId,
        saved.ok
          ? "Вы отписались от новостей РРК. Чтобы снова получать анонсы, нажмите /start."
          : "Не получилось сохранить отписку. Нажмите /stop ещё раз чуть позже.",
      );
      return;
    }

    await rememberUser(chatId, message.from, command === "/start" ? "start" : "message", false);

    if (command === "/start") {
      await sendTelegramWelcome(chatId);
    }

    return;
  }

  const membership = update.my_chat_member;
  const memberChatId = asChatId(membership?.chat?.id);
  if (!membership || !memberChatId || membership.chat?.type !== "private") {
    return;
  }

  const status = membership.new_chat_member?.status;
  const blocked = status === "kicked" || status === "left";
  const user = membership.new_chat_member?.user ?? membership.from;
  await rememberUser(memberChatId, user, "message", blocked);
}
