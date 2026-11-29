"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

import { deliverBroadcast } from "@/components/crm/broadcast-delivery";

export function BroadcastResumeButton({ id }: { id: string }) {
  const router = useRouter();
  const [isSending, setIsSending] = useState(false);
  const [note, setNote] = useState("");

  const handleResume = async () => {
    setIsSending(true);
    setNote("");

    try {
      await deliverBroadcast(id, setNote);
      router.refresh();
    } catch (error) {
      setNote(error instanceof Error ? error.message : "Не удалось продолжить рассылку");
      router.refresh();
    } finally {
      setIsSending(false);
    }
  };

  return (
    <div style={{ display: "grid", gap: 6 }}>
      <button type="button" className="ghost-button" onClick={handleResume} disabled={isSending}>
        {isSending ? "Отправляем…" : "Продолжить"}
      </button>
      {note ? <span className="broadcast-note">{note}</span> : null}
    </div>
  );
}
