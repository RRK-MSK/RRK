"use server";

import { revalidatePath } from "next/cache";

import { requireCrmUser } from "@/lib/crm-auth";
import { ensureSiteContentBucket, getSiteMediaPublicUrl } from "@/lib/site-media";
import { getSupabaseAdminClient } from "@/lib/supabase/server";
import { sendBroadcastBatch, sendBroadcastPreview, startBroadcast } from "@/lib/telegram-broadcast";
import type { BroadcastBatchResult, BroadcastPayload } from "@/lib/telegram-broadcast-types";

type ActionError = { error: string };

const BROADCAST_IMAGE_TYPES = new Set(["image/jpeg", "image/png", "image/webp", "image/gif"]);
const BROADCAST_IMAGE_MAX_BYTES = 15 * 1024 * 1024;

async function storeBroadcastPhoto(file: File) {
  if (!BROADCAST_IMAGE_TYPES.has(file.type)) {
    throw new Error("Нужна картинка JPEG, PNG, WEBP или GIF");
  }

  if (file.size > BROADCAST_IMAGE_MAX_BYTES) {
    throw new Error("Картинка больше 15 МБ");
  }

  const supabase = getSupabaseAdminClient();
  if (!supabase) {
    throw new Error("База CRM не подключена");
  }

  await ensureSiteContentBucket();

  const bytes = Buffer.from(await file.arrayBuffer());
  const sharp = (await import("sharp")).default;
  const compressed = await sharp(bytes)
    .rotate()
    .resize({ width: 1280, height: 1280, fit: "inside", withoutEnlargement: true })
    .jpeg({ quality: 82 })
    .toBuffer();

  const path = `broadcasts/${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}.jpg`;
  const { error } = await supabase.storage.from("site-content").upload(path, compressed, {
    contentType: "image/jpeg",
    cacheControl: "31536000",
    upsert: false,
  });

  if (error) {
    throw new Error("Не удалось загрузить картинку");
  }

  const url = getSiteMediaPublicUrl(path);
  if (!url.startsWith("https://")) {
    throw new Error("Не удалось получить ссылку на картинку");
  }

  return url;
}

function revalidateBroadcast() {
  revalidatePath("/crm/broadcast");
}

function actionError(error: unknown, fallback: string) {
  const message = error instanceof Error ? error.message : "";
  if (message === "Unauthorized") {
    return "Сессия CRM истекла. Войдите снова.";
  }
  if (message === "Forbidden") {
    return "Нет доступа к CRM.";
  }
  return message || fallback;
}

export async function createTelegramBroadcast(input: BroadcastPayload): Promise<{ id: string; audience: number } | ActionError> {
  try {
    await requireCrmUser();
    const result = await startBroadcast(input);
    revalidateBroadcast();
    return result;
  } catch (error) {
    return { error: actionError(error, "Не удалось создать рассылку") };
  }
}

export async function deliverTelegramBroadcastBatch(broadcastId: string): Promise<BroadcastBatchResult | ActionError> {
  try {
    await requireCrmUser();
    const result = await sendBroadcastBatch(broadcastId);
    revalidateBroadcast();
    return result;
  } catch (error) {
    return { error: actionError(error, "Не удалось отправить рассылку") };
  }
}

export async function previewTelegramBroadcast(input: BroadcastPayload, previewUsername: string): Promise<{ ok: true } | ActionError> {
  try {
    await requireCrmUser();
    await sendBroadcastPreview(input, previewUsername);
    return { ok: true as const };
  } catch (error) {
    return { error: actionError(error, "Не удалось отправить предпросмотр") };
  }
}

export async function uploadBroadcastPhoto(formData: FormData): Promise<{ url: string } | ActionError> {
  try {
    await requireCrmUser();
    const file = formData.get("photo");
    if (!(file instanceof File) || file.size <= 0) {
      return { error: "Выберите картинку" };
    }

    const url = await storeBroadcastPhoto(file);
    return { url };
  } catch (error) {
    return { error: actionError(error, "Не удалось загрузить картинку") };
  }
}
