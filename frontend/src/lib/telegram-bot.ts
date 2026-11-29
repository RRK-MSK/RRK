import { createHmac, timingSafeEqual } from "crypto";

import type { BroadcastButton, PreparedBroadcastMessage } from "@/lib/telegram-broadcast-types";

export const TELEGRAM_ADMIN_CHAT_ID = "-1003991978010";
export const TELEGRAM_MINI_APP_URL = "https://rrclub.site";
export const TELEGRAM_APP_BUTTON_TEXT = "Открыть приложение";

const MESSAGE_LIMIT = 4096;
const CAPTION_LIMIT = 1000;

export type TelegramPerson = {
  id: number;
  username?: string;
  firstName?: string;
  lastName?: string;
  languageCode?: string;
};

function nonEmpty(value: string | undefined) {
  const trimmed = value?.trim();
  return trimmed ? trimmed : "";
}

export function getUserBotToken() {
  return nonEmpty(process.env.TELEGRAM_BOT) || nonEmpty(process.env.TELEGRAM_BOT_TOKEN) || null;
}

export function getTelegramBotTokens() {
  const tokens = [process.env.TELEGRAM_BOT, process.env.TELEGRAM_BOT_TOKEN].map((value) => nonEmpty(value));
  return [...new Set(tokens.filter(Boolean))];
}

export function isUserBotConfigured() {
  return Boolean(getUserBotToken());
}

function escapeHtml(value: string) {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

function sanitizeHref(url: string) {
  if (!/^https?:\/\//i.test(url) || /[\s"'<>]/.test(url)) {
    return null;
  }

  return url;
}

export function formatBroadcastHtml(raw: string) {
  const escaped = escapeHtml(raw);
  const withLinks = escaped.replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, (match, label: string, url: string) => {
    const href = sanitizeHref(url);
    if (!href) {
      return match;
    }

    return `<a href="${href.replace(/&/g, "&amp;")}">${label}</a>`;
  });

  return withLinks.replace(/\*\*([^*\n]+)\*\*/g, "<b>$1</b>");
}

export function parseHttpsUrl(value: string, label: string) {
  const trimmed = value.trim();
  if (!trimmed) {
    return "";
  }

  let url: URL;
  try {
    url = new URL(trimmed);
  } catch {
    throw new Error(`${label}: нужна полная ссылка, которая начинается с https://`);
  }

  if (url.protocol !== "https:") {
    throw new Error(`${label}: допустима только ссылка https://`);
  }

  return url.toString();
}

const MAX_BROADCAST_PHOTOS = 10;

export function prepareBroadcastMessage(input: {
  title: string;
  body: string;
  photoUrls: string[];
  includeAppButton: boolean;
  linkText: string;
  linkUrl: string;
}): PreparedBroadcastMessage {
  const title = input.title.trim();
  const body = input.body.trim();
  const linkText = input.linkText.trim();
  const linkUrl = input.linkUrl.trim();

  if (!title) {
    throw new Error("Добавьте заголовок");
  }

  if (title.length > 120) {
    throw new Error("Заголовок длиннее 120 символов");
  }

  if (!body) {
    throw new Error("Добавьте текст сообщения");
  }

  if (body.length > 3500) {
    throw new Error("Текст длиннее 3500 символов");
  }

  const photoUrls = input.photoUrls.map((url) => parseHttpsUrl(url, "Картинка")).filter(Boolean);

  if (photoUrls.length > MAX_BROADCAST_PHOTOS) {
    throw new Error("Telegram принимает не больше 10 картинок");
  }

  const html = `<b>${escapeHtml(title)}</b>\n\n${formatBroadcastHtml(body)}`;
  const limit = photoUrls.length ? CAPTION_LIMIT : MESSAGE_LIMIT;

  if (html.length > limit) {
    throw new Error(
      photoUrls.length
        ? "С картинкой сообщение не длиннее 1000 символов. Уберите картинку или сократите текст."
        : "Сообщение длиннее лимита Telegram",
    );
  }

  const buttons: BroadcastButton[] = [];

  if (input.includeAppButton) {
    buttons.push({ text: TELEGRAM_APP_BUTTON_TEXT, webAppUrl: TELEGRAM_MINI_APP_URL });
  }

  if (linkText || linkUrl) {
    if (!linkText || !linkUrl) {
      throw new Error("Для дополнительной кнопки нужны и текст, и ссылка");
    }

    if (linkText.length > 64) {
      throw new Error("Текст кнопки длиннее 64 символов");
    }

    buttons.push({ text: linkText, url: parseHttpsUrl(linkUrl, "Кнопка") });
  }

  return {
    html,
    photoUrls,
    buttons,
  };
}

export function readTelegramWebAppUser(initData: string, tokens: string[]): TelegramPerson | null {
  for (const token of tokens) {
    const user = readTelegramWebAppUserWithToken(initData, token);
    if (user) {
      return user;
    }
  }

  return null;
}

function readTelegramWebAppUserWithToken(initData: string, botToken: string): TelegramPerson | null {
  const params = new URLSearchParams(initData);
  const hash = params.get("hash") ?? "";

  if (!/^[a-f0-9]{64}$/i.test(hash)) {
    return null;
  }

  params.delete("hash");
  const dataCheckString = [...params.entries()]
    .sort(([left], [right]) => left.localeCompare(right))
    .map(([key, value]) => `${key}=${value}`)
    .join("\n");
  const secret = createHmac("sha256", "WebAppData").update(botToken).digest();
  const computed = createHmac("sha256", secret).update(dataCheckString).digest("hex");
  const computedBuffer = Buffer.from(computed, "hex");
  const hashBuffer = Buffer.from(hash, "hex");

  if (computedBuffer.length !== hashBuffer.length || !timingSafeEqual(computedBuffer, hashBuffer)) {
    return null;
  }

  const authDate = Number(params.get("auth_date") || 0);
  if (!authDate || Date.now() / 1000 - authDate > 60 * 60 * 24 * 7) {
    return null;
  }

  const userRaw = params.get("user");
  if (!userRaw) {
    return null;
  }

  try {
    const user = JSON.parse(userRaw) as {
      id?: number;
      username?: string;
      first_name?: string;
      last_name?: string;
      language_code?: string;
    };

    if (!user.id || !Number.isSafeInteger(user.id)) {
      return null;
    }

    return {
      id: user.id,
      username: user.username,
      firstName: user.first_name,
      lastName: user.last_name,
      languageCode: user.language_code,
    };
  } catch {
    return null;
  }
}

type TelegramApiResult = {
  ok: boolean;
  description?: string;
  error_code?: number;
  parameters?: { retry_after?: number };
};

export type OutboundTelegramResult =
  | { kind: "sent" }
  | { kind: "blocked"; description: string }
  | { kind: "failed"; description: string }
  | { kind: "fatal"; description: string; retryable: boolean };

function replyMarkup(buttons: BroadcastButton[], mode: "private" | "preview") {
  if (!buttons.length) {
    return undefined;
  }

  return {
    inline_keyboard: buttons.map((button) => [
      button.webAppUrl
        ? mode === "preview"
          ? { text: button.text, url: button.webAppUrl }
          : { text: button.text, web_app: { url: button.webAppUrl } }
        : { text: button.text, url: button.url },
    ]),
  };
}

async function callTelegram(method: string, body: Record<string, unknown>, allowRetry = true): Promise<TelegramApiResult> {
  const token = getUserBotToken();
  if (!token) {
    return { ok: false, description: "TELEGRAM_BOT is not set" };
  }

  const response = await fetch(`https://api.telegram.org/bot${token}/${method}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const data = (await response.json()) as TelegramApiResult;

  if (!data.ok && data.error_code === 429 && allowRetry) {
    const retryAfter = Math.min(data.parameters?.retry_after ?? 1, 20);
    await new Promise((resolve) => setTimeout(resolve, retryAfter * 1000));
    return callTelegram(method, body, false);
  }

  return data;
}

function classifyTelegramResult(data: TelegramApiResult): OutboundTelegramResult {
  if (data.ok) {
    return { kind: "sent" };
  }

  const description = data.description || "Telegram не принял сообщение";

  if (data.error_code === 429) {
    return {
      kind: "fatal",
      retryable: true,
      description: "Telegram временно ограничил отправку. Подождите минуту и нажмите «Продолжить».",
    };
  }

  if (
    data.error_code === 403 ||
    /blocked|initiate conversation|user is deactivated|chat not found|bot was kicked/i.test(description)
  ) {
    return { kind: "blocked", description };
  }

  if (/failed to get http|wrong type of the web page content|can't use file of type/i.test(description)) {
    return {
      kind: "fatal",
      retryable: false,
      description: "Telegram не смог открыть картинку. Попробуйте другой файл.",
    };
  }

  if (/parse entities|can't parse|wrong http url|button_url|web app|inline keyboard/i.test(description)) {
    return {
      kind: "fatal",
      retryable: false,
      description: "Telegram не принял текст или кнопку. Проверьте жирный текст, ссылки и картинку.",
    };
  }

  return { kind: "failed", description };
}

export async function sendPreparedTelegramMessage(
  chatId: string | number,
  message: PreparedBroadcastMessage,
  mode: "private" | "preview",
) {
  const markup = replyMarkup(message.buttons, mode);

  if (message.photoUrls.length > 1) {
    const album = await callTelegram("sendMediaGroup", {
      chat_id: chatId,
      media: message.photoUrls.map((url, index) => ({
        type: "photo",
        media: url,
        ...(index === 0 ? { caption: message.html, parse_mode: "HTML" } : {}),
      })),
    });
    const albumResult = classifyTelegramResult(album);
    if (albumResult.kind !== "sent" || !markup) {
      return albumResult;
    }

    const buttonsMessage = await callTelegram("sendMessage", {
      chat_id: chatId,
      text: "👇",
      reply_markup: markup,
    });
    return classifyTelegramResult(buttonsMessage);
  }

  const data = message.photoUrls.length === 1
    ? await callTelegram("sendPhoto", {
        chat_id: chatId,
        photo: message.photoUrls[0],
        caption: message.html,
        parse_mode: "HTML",
        reply_markup: markup,
      })
    : await callTelegram("sendMessage", {
        chat_id: chatId,
        text: message.html,
        parse_mode: "HTML",
        reply_markup: markup,
      });

  return classifyTelegramResult(data);
}

export async function sendTelegramText(chatId: string | number, text: string) {
  const data = await callTelegram("sendMessage", {
    chat_id: chatId,
    text,
  });

  return data.ok;
}

export async function sendTelegramWelcome(chatId: string | number) {
  const message = `Добро пожаловать в РРК.\n\nМесто, где:\n— все друг другу ученики и учителя;\n— кринжа не существует;\n— тебя слышат и слушают.\n\n👇 Открой приложение там тебя ждут ближайшие занятия, запись и всё, что нужно для старта!`;
  const data = await callTelegram("sendPhoto", {
    chat_id: chatId,
    photo: "https://rrclub.site/welcome-doodle.png",
    caption: message,
    reply_markup: {
      inline_keyboard: [
        [
          {
            text: TELEGRAM_APP_BUTTON_TEXT,
            web_app: { url: TELEGRAM_MINI_APP_URL },
          },
        ],
      ],
    },
  });

  return data.ok;
}
