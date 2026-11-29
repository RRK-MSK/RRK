import "server-only";

import { getSupabaseAdminClient } from "@/lib/supabase/server";

export type SubscriberSource = "start" | "message" | "mini_app";

type SubscriberInput = {
  chatId: number;
  username?: string | null;
  firstName?: string | null;
  lastName?: string | null;
  languageCode?: string | null;
  source: SubscriberSource;
  isBlocked: boolean;
};

function clip(value: string | null | undefined, max: number) {
  const trimmed = value?.trim();
  if (!trimmed) {
    return null;
  }

  return trimmed.slice(0, max);
}

function cleanUsername(value: string | null | undefined) {
  const trimmed = clip(value, 64);
  return trimmed?.replace(/^@/, "") || null;
}

function isMissingRelation(error: { code?: string; message?: string } | null) {
  if (!error) {
    return false;
  }

  return error.code === "42P01" || error.code === "PGRST205" || /does not exist|schema cache/i.test(error.message ?? "");
}

export async function upsertTelegramSubscriber(input: SubscriberInput) {
  const supabase = getSupabaseAdminClient();
  if (!supabase || !Number.isSafeInteger(input.chatId)) {
    return { ok: false as const, reason: "no-db" };
  }

  const now = new Date().toISOString();
  const patch: Record<string, unknown> = {
    is_blocked: input.isBlocked,
    blocked_at: input.isBlocked ? now : null,
    last_seen_at: now,
  };
  const username = cleanUsername(input.username);
  const firstName = clip(input.firstName, 128);
  const lastName = clip(input.lastName, 128);
  const languageCode = clip(input.languageCode, 16);

  if (username) patch.username = username;
  if (firstName) patch.first_name = firstName;
  if (lastName) patch.last_name = lastName;
  if (languageCode) patch.language_code = languageCode;

  const { data: existing, error: readError } = await supabase
    .from("telegram_subscribers")
    .select("chat_id")
    .eq("chat_id", input.chatId)
    .maybeSingle();

  if (readError) {
    if (isMissingRelation(readError)) {
      return { ok: false as const, reason: "missing-table" };
    }

    console.error("Failed to read telegram subscriber:", readError.message);
    return { ok: false as const, reason: readError.message };
  }

  if (existing) {
    const { error } = await supabase.from("telegram_subscribers").update(patch).eq("chat_id", input.chatId);
    if (error) {
      console.error("Failed to update telegram subscriber:", error.message);
      return { ok: false as const, reason: error.message };
    }

    return { ok: true as const };
  }

  const { error } = await supabase.from("telegram_subscribers").insert({
    chat_id: input.chatId,
    source: input.source,
    username,
    first_name: firstName,
    last_name: lastName,
    language_code: languageCode,
    ...patch,
  });

  if (error?.code === "23505") {
    const { error: updateError } = await supabase.from("telegram_subscribers").update(patch).eq("chat_id", input.chatId);
    if (updateError) {
      console.error("Failed to update telegram subscriber:", updateError.message);
      return { ok: false as const, reason: updateError.message };
    }

    return { ok: true as const };
  }

  if (error) {
    if (isMissingRelation(error)) {
      return { ok: false as const, reason: "missing-table" };
    }

    console.error("Failed to insert telegram subscriber:", error.message);
    return { ok: false as const, reason: error.message };
  }

  return { ok: true as const };
}

export async function markTelegramSubscriberBlocked(chatId: number) {
  const supabase = getSupabaseAdminClient();
  if (!supabase || !Number.isSafeInteger(chatId)) {
    return;
  }

  const now = new Date().toISOString();
  await supabase
    .from("telegram_subscribers")
    .update({
      is_blocked: true,
      blocked_at: now,
      last_seen_at: now,
    })
    .eq("chat_id", chatId);
}
