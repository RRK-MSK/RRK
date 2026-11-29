"use client";

import { deliverTelegramBroadcastBatch } from "@/app/crm/broadcast/actions";

export async function deliverBroadcast(id: string, onProgress: (text: string) => void) {
  let guard = 0;

  while (guard < 500) {
    guard += 1;
    const result = await deliverTelegramBroadcastBatch(id);
    if ("error" in result) {
      throw new Error(result.error);
    }
    const undelivered = result.failed + result.blocked;
    onProgress(
      result.remaining > 0
        ? `Отправлено ${result.sent} из ${result.audience}. Не доставлено: ${undelivered}. Осталось ${result.remaining}.`
        : `Готово: ${result.sent} из ${result.audience}. Не доставлено: ${undelivered}.`,
    );

    if (result.remaining <= 0) {
      return result;
    }

    if (result.processed <= 0) {
      throw new Error("Отправка остановилась. Нажмите «Продолжить» в истории.");
    }
  }

  throw new Error("Рассылка слишком большая. Нажмите «Продолжить» в истории.");
}
