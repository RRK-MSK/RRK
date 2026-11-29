import "server-only";

import type { User } from "@supabase/supabase-js";

import { requireCrmUser } from "@/lib/crm-auth";
import {
  isUserBotConfigured,
  prepareBroadcastMessage,
  sendPreparedTelegramMessage,
  sendTelegramText,
} from "@/lib/telegram-bot";
import type { BroadcastBatchResult, BroadcastPayload } from "@/lib/telegram-broadcast-types";
import { markTelegramSubscriberBlocked } from "@/lib/telegram-subscribers";
import { getSupabaseAdminClient } from "@/lib/supabase/server";

const BATCH_SIZE = 15;

function encodeBroadcastPhotos(urls: string[]) {
  if (!urls.length) {
    return null;
  }

  if (urls.length === 1) {
    return urls[0];
  }

  return JSON.stringify(urls);
}

function decodeBroadcastPhotos(value: string | null | undefined) {
  if (!value?.trim()) {
    return [];
  }

  const trimmed = value.trim();
  if (trimmed.startsWith("[")) {
    try {
      const parsed = JSON.parse(trimmed) as unknown;
      if (Array.isArray(parsed)) {
        return parsed.filter((item): item is string => typeof item === "string").slice(0, 10);
      }
    } catch {
      return [];
    }
  }

  return [trimmed];
}

export type BroadcastSubscriberRow = {
  chatId: string;
  name: string;
  telegram: string;
  source: string;
  status: string;
  seenAt: string;
};

export type BroadcastHistoryRow = {
  id: string;
  title: string;
  status: string;
  statusLabel: string;
  audience: number;
  sent: number;
  failed: number;
  blocked: number;
  createdAt: string;
};

export type BroadcastPageData = {
  botConfigured: boolean;
  tablesReady: boolean;
  notice: string | null;
  reachable: number;
  blocked: number;
  subscribers: BroadcastSubscriberRow[];
  broadcasts: BroadcastHistoryRow[];
};

type SubscriberDbRow = {
  chat_id: number | string;
  username: string | null;
  first_name: string | null;
  last_name: string | null;
  source: string | null;
  is_blocked: boolean;
  last_seen_at: string | null;
};

type BroadcastDbRow = {
  id: string;
  title: string;
  status: string;
  audience_count: number;
  sent_count: number;
  failed_count: number;
  blocked_count: number;
  created_at: string;
};

function isMissingRelation(error: { code?: string; message?: string } | null) {
  if (!error) {
    return false;
  }

  return error.code === "42P01" || error.code === "PGRST205" || /does not exist|schema cache/i.test(error.message ?? "");
}

function formatMoscow(value?: string | null) {
  if (!value) {
    return "—";
  }

  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    return "—";
  }

  return new Intl.DateTimeFormat("ru-RU", {
    timeZone: "Europe/Moscow",
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  }).format(date);
}

function sourceLabel(source: string | null) {
  if (source === "mini_app") return "Мини-приложение";
  if (source === "message") return "Написал боту";
  return "Нажал /start";
}

function statusLabel(status: string) {
  if (status === "sent") return "Отправлена";
  if (status === "sending") return "Идёт отправка";
  if (status === "failed") return "Остановлена";
  return status;
}

function subscriberName(row: SubscriberDbRow) {
  const name = [row.first_name, row.last_name].filter(Boolean).join(" ").trim();
  return name || "Без имени";
}

export async function getBroadcastPageData(): Promise<BroadcastPageData> {
  const empty: BroadcastPageData = {
    botConfigured: isUserBotConfigured(),
    tablesReady: false,
    notice: null,
    reachable: 0,
    blocked: 0,
    subscribers: [],
    broadcasts: [],
  };

  const supabase = getSupabaseAdminClient();
  if (!supabase) {
    return {
      ...empty,
      notice: "База CRM не подключена, поэтому список подписчиков прочитать нельзя.",
    };
  }

  const [reachableResponse, blockedResponse, subscribersResponse, broadcastsResponse] = await Promise.all([
    supabase.from("telegram_subscribers").select("*", { count: "exact", head: true }).eq("is_blocked", false),
    supabase.from("telegram_subscribers").select("*", { count: "exact", head: true }).eq("is_blocked", true),
    supabase
      .from("telegram_subscribers")
      .select("chat_id, username, first_name, last_name, source, is_blocked, last_seen_at")
      .order("last_seen_at", { ascending: false })
      .limit(100),
    supabase
      .from("telegram_broadcasts")
      .select("id, title, status, audience_count, sent_count, failed_count, blocked_count, created_at")
      .order("created_at", { ascending: false })
      .limit(15),
  ]);

  const firstError = reachableResponse.error || blockedResponse.error || subscribersResponse.error || broadcastsResponse.error;
  if (isMissingRelation(firstError)) {
    return {
      ...empty,
      notice: "Таблицы рассылки ещё не созданы. Выполните SQL из supabase/migrations/telegram_broadcasts.sql в Supabase.",
    };
  }

  if (firstError) {
    return {
      ...empty,
      notice: "Не удалось прочитать рассылку. Проверьте подключение к базе.",
    };
  }

  const subscribers = (subscribersResponse.data ?? []) as SubscriberDbRow[];
  const broadcasts = (broadcastsResponse.data ?? []) as BroadcastDbRow[];
  const notices = [
    empty.botConfigured
      ? null
      : "Бот не настроен: заполните TELEGRAM_BOT на сервере. Пока токен пустой, сообщения уйти не могут.",
  ].filter(Boolean);

  return {
    botConfigured: empty.botConfigured,
    tablesReady: true,
    notice: notices[0] ?? null,
    reachable: reachableResponse.count ?? 0,
    blocked: blockedResponse.count ?? 0,
    subscribers: subscribers.map((row) => ({
      chatId: String(row.chat_id),
      name: subscriberName(row),
      telegram: row.username ? `@${row.username}` : `id ${row.chat_id}`,
      source: sourceLabel(row.source),
      status: row.is_blocked ? "Недоступен" : "Активен",
      seenAt: formatMoscow(row.last_seen_at),
    })),
    broadcasts: broadcasts.map((row) => ({
      id: row.id,
      title: row.title,
      status: row.status,
      statusLabel: statusLabel(row.status),
      audience: row.audience_count,
      sent: row.sent_count,
      failed: row.failed_count,
      blocked: row.blocked_count,
      createdAt: formatMoscow(row.created_at),
    })),
  };
}

async function listReachableChatIds() {
  const supabase = getSupabaseAdminClient();
  if (!supabase) {
    throw new Error("База CRM не подключена");
  }

  const ids: number[] = [];
  const pageSize = 1000;

  for (let from = 0; ; from += pageSize) {
    const { data, error } = await supabase
      .from("telegram_subscribers")
      .select("chat_id")
      .eq("is_blocked", false)
      .order("chat_id", { ascending: true })
      .range(from, from + pageSize - 1);

    if (error) {
      if (isMissingRelation(error)) {
        throw new Error("Таблицы рассылки ещё не созданы. Выполните SQL из supabase/migrations/telegram_broadcasts.sql");
      }

      throw new Error("Не удалось собрать список подписчиков");
    }

    const rows = data ?? [];
    for (const row of rows) {
      const chatId = Number(row.chat_id);
      if (Number.isSafeInteger(chatId)) {
        ids.push(chatId);
      }
    }

    if (rows.length < pageSize) {
      break;
    }
  }

  return ids;
}

export async function createBroadcast(input: BroadcastPayload, user: User) {
  if (!isUserBotConfigured()) {
    throw new Error("TELEGRAM_BOT не задан, отправлять некуда");
  }

  const message = prepareBroadcastMessage(input);
  const supabase = getSupabaseAdminClient();
  if (!supabase) {
    throw new Error("База CRM не подключена");
  }

  const chatIds = await listReachableChatIds();
  if (!chatIds.length) {
    throw new Error("Пока некому отправлять. Люди появятся, когда нажмут /start у бота или откроют мини-приложение.");
  }

  const { data: created, error: createError } = await supabase
    .from("telegram_broadcasts")
    .insert({
      title: input.title.trim(),
      body: input.body.trim(),
      photo_url: encodeBroadcastPhotos(message.photoUrls),
      button_text: input.linkText.trim() || null,
      button_url: input.linkUrl.trim() || null,
      include_app_button: input.includeAppButton,
      status: "sending",
      audience_count: chatIds.length,
      created_by: user.email ?? null,
    })
    .select("id")
    .single();

  if (createError || !created) {
    if (isMissingRelation(createError)) {
      throw new Error("Таблицы рассылки ещё не созданы. Выполните SQL из supabase/migrations/telegram_broadcasts.sql");
    }

    throw new Error("Не удалось создать рассылку");
  }

  const broadcastId = created.id as string;
  const chunkSize = 500;

  for (let index = 0; index < chatIds.length; index += chunkSize) {
    const chunk = chatIds.slice(index, index + chunkSize).map((chatId) => ({
      broadcast_id: broadcastId,
      chat_id: chatId,
      status: "pending",
    }));
    const { error } = await supabase.from("telegram_broadcast_deliveries").insert(chunk);

    if (error) {
      await supabase.from("telegram_broadcasts").delete().eq("id", broadcastId);
      throw new Error("Не удалось подготовить получателей");
    }
  }

  return { id: broadcastId, audience: chatIds.length };
}

async function refreshBroadcastCounts(broadcastId: string): Promise<BroadcastBatchResult> {
  const supabase = getSupabaseAdminClient();
  if (!supabase) {
    throw new Error("База CRM не подключена");
  }

  const { data, error } = await supabase.from("telegram_broadcast_deliveries").select("status").eq("broadcast_id", broadcastId);
  if (error || !data) {
    throw new Error("Не удалось обновить статус рассылки");
  }

  const sent = data.filter((row) => row.status === "sent").length;
  const failed = data.filter((row) => row.status === "failed").length;
  const blocked = data.filter((row) => row.status === "blocked").length;
  const remaining = data.filter((row) => row.status === "pending").length;
  const status = remaining === 0 ? "sent" : "sending";

  const { error: updateError } = await supabase
    .from("telegram_broadcasts")
    .update({
      sent_count: sent,
      failed_count: failed,
      blocked_count: blocked,
      status,
      finished_at: remaining === 0 ? new Date().toISOString() : null,
    })
    .eq("id", broadcastId);

  if (updateError) {
    throw new Error("Не удалось сохранить итог рассылки");
  }

  return {
    id: broadcastId,
    audience: data.length,
    sent,
    failed,
    blocked,
    remaining,
    processed: 0,
    status,
  };
}

export async function sendBroadcastBatch(broadcastId: string): Promise<BroadcastBatchResult> {
  if (!/^[0-9a-f-]{36}$/i.test(broadcastId)) {
    throw new Error("Некорректная рассылка");
  }

  if (!isUserBotConfigured()) {
    throw new Error("TELEGRAM_BOT не задан");
  }

  const supabase = getSupabaseAdminClient();
  if (!supabase) {
    throw new Error("База CRM не подключена");
  }

  const { data: broadcast, error: broadcastError } = await supabase
    .from("telegram_broadcasts")
    .select("id, title, body, photo_url, button_text, button_url, include_app_button, status")
    .eq("id", broadcastId)
    .maybeSingle();

  if (broadcastError || !broadcast) {
    throw new Error("Рассылка не найдена");
  }

  if (broadcast.status === "sent") {
    const done = await refreshBroadcastCounts(broadcastId);
    return { ...done, processed: 0 };
  }

  if (broadcast.status === "failed") {
    throw new Error("Эта рассылка остановлена: Telegram не принял текст или кнопку. Соберите новую.");
  }

  const message = prepareBroadcastMessage({
    title: broadcast.title,
    body: broadcast.body,
    photoUrls: decodeBroadcastPhotos(broadcast.photo_url),
    includeAppButton: broadcast.include_app_button,
    linkText: broadcast.button_text ?? "",
    linkUrl: broadcast.button_url ?? "",
  });

  const { data: pending, error: pendingError } = await supabase
    .from("telegram_broadcast_deliveries")
    .select("id, chat_id")
    .eq("broadcast_id", broadcastId)
    .eq("status", "pending")
    .limit(BATCH_SIZE);

  if (pendingError) {
    throw new Error("Не удалось взять следующую пачку получателей");
  }

  let processed = 0;

  for (const delivery of pending ?? []) {
    const result = await sendPreparedTelegramMessage(delivery.chat_id, message, "private");
    processed += 1;

    if (result.kind === "fatal") {
      await refreshBroadcastCounts(broadcastId);
      if (!result.retryable) {
        await supabase
          .from("telegram_broadcasts")
          .update({ status: "failed", finished_at: new Date().toISOString() })
          .eq("id", broadcastId);
      }
      throw new Error(result.description || "Telegram остановил рассылку");
    }

    const status = result.kind === "sent" ? "sent" : result.kind === "blocked" ? "blocked" : "failed";
    await supabase
      .from("telegram_broadcast_deliveries")
      .update({
        status,
        error: result.kind === "sent" ? null : result.description,
      })
      .eq("id", delivery.id);

    if (result.kind === "blocked") {
      await markTelegramSubscriberBlocked(Number(delivery.chat_id));
    }

    await new Promise((resolve) => setTimeout(resolve, 40));
  }

  const counts = await refreshBroadcastCounts(broadcastId);
  return { ...counts, processed };
}

function cleanTelegramUsername(value: string) {
  return value.trim().replace(/^@/, "").replace(/\s+/g, "");
}

async function resolvePreviewChatId(requestedUsername: string) {
  const typed = cleanTelegramUsername(requestedUsername);
  if (/^\d+$/.test(typed)) {
    return typed;
  }

  const username = typed || cleanTelegramUsername(process.env.TELEGRAM_PREVIEW_USERNAME || "");
  if (username) {
    const supabase = getSupabaseAdminClient();
    if (!supabase) {
      throw new Error("База CRM не подключена");
    }

    const { data, error } = await supabase
      .from("telegram_subscribers")
      .select("chat_id, is_blocked")
      .ilike("username", username)
      .order("last_seen_at", { ascending: false })
      .limit(1);

    if (error) {
      throw new Error("Не удалось найти админа среди тех, кто открывал бота");
    }

    const row = data?.[0];
    if (!row || row.is_blocked) {
      throw new Error(`Бот не может написать @${username} в личку. Этот аккаунт ещё не нажимал /start у @RRKclub_bot.`);
    }

    return String(row.chat_id);
  }

  const chatId = (process.env.TELEGRAM_PREVIEW_CHAT_ID || "").trim();
  if (/^\d+$/.test(chatId)) {
    return chatId;
  }

  throw new Error("Укажите @username админа. Предпросмотр придёт ему в личку от бота.");
}

export async function sendBroadcastPreview(input: BroadcastPayload, previewUsername: string) {
  if (!isUserBotConfigured()) {
    throw new Error("TELEGRAM_BOT не задан, предпросмотр отправить нельзя");
  }

  const chatId = await resolvePreviewChatId(previewUsername);
  const message = prepareBroadcastMessage(input);
  await sendTelegramText(chatId, "Предпросмотр рассылки. Следующее сообщение увидят подписчики.");
  const result = await sendPreparedTelegramMessage(chatId, message, "private");

  if (result.kind !== "sent") {
    const details = result.description ? ` ${result.description}` : "";
    throw new Error(result.kind === "fatal" ? result.description : `Бот не смог написать в личку.${details}`);
  }
}

export async function startBroadcast(input: BroadcastPayload) {
  const user = await requireCrmUser();
  return createBroadcast(input, user);
}
