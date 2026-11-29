"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";

import { createTelegramBroadcast, previewTelegramBroadcast, uploadBroadcastPhoto } from "@/app/crm/broadcast/actions";
import { deliverBroadcast } from "@/components/crm/broadcast-delivery";
import type { BroadcastPayload } from "@/lib/telegram-broadcast-types";

type BroadcastComposerProps = {
  reachable: number;
  botConfigured: boolean;
};

const MAX_PHOTOS = 10;
const PREVIEW_USERNAME_KEY = "rrk_broadcast_preview_username";

type SelectedPhoto = {
  id: string;
  file: File;
  previewUrl: string;
};

const emptyPayload: BroadcastPayload = {
  title: "",
  body: "",
  photoUrls: [],
  includeAppButton: true,
  linkText: "",
  linkUrl: "",
};

function peopleLabel(count: number) {
  const mod10 = count % 10;
  const mod100 = count % 100;
  if (mod10 === 1 && mod100 !== 11) return `${count} подписчику`;
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return `${count} подписчикам`;
  return `${count} подписчикам`;
}

export function BroadcastComposer({ reachable, botConfigured }: BroadcastComposerProps) {
  const router = useRouter();
  const [payload, setPayload] = useState<BroadcastPayload>(emptyPayload);
  const [isSending, setIsSending] = useState(false);
  const [isPreviewing, setIsPreviewing] = useState(false);
  const [note, setNote] = useState("");
  const [previewUsername, setPreviewUsername] = useState("");
  const [photos, setPhotos] = useState<SelectedPhoto[]>([]);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const photosRef = useRef<SelectedPhoto[]>([]);
  const uploadedPhotos = useRef(new Map<File, string>());
  photosRef.current = photos;

  const update = <K extends keyof BroadcastPayload>(key: K, value: BroadcastPayload[K]) => {
    setPayload((current) => ({ ...current, [key]: value }));
  };

  useEffect(() => {
    const saved = window.localStorage.getItem(PREVIEW_USERNAME_KEY);
    if (saved) {
      setPreviewUsername(saved);
    }

    return () => {
      photosRef.current.forEach((photo) => URL.revokeObjectURL(photo.previewUrl));
    };
  }, []);

  const clearPhotos = () => {
    photosRef.current.forEach((photo) => URL.revokeObjectURL(photo.previewUrl));
    uploadedPhotos.current.clear();
    setPhotos([]);
    if (fileInputRef.current) {
      fileInputRef.current.value = "";
    }
  };

  const addPhotos = (list: FileList | null) => {
    const incoming = [...(list ?? [])];
    if (!incoming.length) {
      return;
    }

    setPhotos((current) => {
      const next = [...current];
      for (const file of incoming) {
        if (next.length >= MAX_PHOTOS) {
          break;
        }
        next.push({
          id: `${file.name}-${file.size}-${file.lastModified}-${next.length}`,
          file,
          previewUrl: URL.createObjectURL(file),
        });
      }
      return next;
    });

    if (photos.length + incoming.length > MAX_PHOTOS) {
      setNote("Можно приложить не больше 10 картинок. Лишние не добавлены.");
    }

    if (fileInputRef.current) {
      fileInputRef.current.value = "";
    }
  };

  const removePhoto = (id: string) => {
    setPhotos((current) => {
      const photo = current.find((item) => item.id === id);
      if (photo) {
        URL.revokeObjectURL(photo.previewUrl);
        uploadedPhotos.current.delete(photo.file);
      }
      return current.filter((item) => item.id !== id);
    });
  };

  const payloadWithPhoto = async (current: BroadcastPayload) => {
    const photoUrls: string[] = [];

    for (const photo of photos) {
      const cached = uploadedPhotos.current.get(photo.file);
      if (cached) {
        photoUrls.push(cached);
        continue;
      }

      const data = new FormData();
      data.set("photo", photo.file);
      const uploaded = await uploadBroadcastPhoto(data);
      if ("error" in uploaded) {
        throw new Error(uploaded.error);
      }
      uploadedPhotos.current.set(photo.file, uploaded.url);
      photoUrls.push(uploaded.url);
    }

    return { ...current, photoUrls };
  };

  const canSubmit = botConfigured && !isSending && !isPreviewing;
  const previewButtons = [
    payload.includeAppButton ? "Открыть приложение" : "",
    payload.linkText.trim(),
  ].filter(Boolean);

  const handlePreview = async () => {
    setIsPreviewing(true);
    setNote(photos.length ? "Загружаем картинки…" : "");

    try {
      const ready = await payloadWithPhoto(payload);
      setNote("");
      const preview = await previewTelegramBroadcast(ready, previewUsername);
      if ("error" in preview) {
        setNote(preview.error);
        return;
      }
      const recipient = previewUsername.trim() || "админу";
      setNote(`Предпросмотр ушёл в личку ${recipient.startsWith("@") || recipient === "админу" ? recipient : `@${recipient}`}.`);
      window.localStorage.setItem(PREVIEW_USERNAME_KEY, previewUsername.trim());
    } catch (error) {
      setNote(error instanceof Error ? error.message : "Не удалось отправить предпросмотр");
    } finally {
      setIsPreviewing(false);
    }
  };

  const handleSend = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!canSubmit) {
      return;
    }

    if (reachable < 1) {
      setNote("Пока некому отправлять. Список появится, когда люди нажмут /start или откроют мини-приложение.");
      return;
    }

    const confirmed = window.confirm(`Отправить рассылку ${peopleLabel(reachable)}? После старта её нельзя забрать назад.`);
    if (!confirmed) {
      return;
    }

    setIsSending(true);
    setNote(photos.length ? "Загружаем картинки…" : "Собираем список получателей…");

    try {
      const ready = await payloadWithPhoto(payload);
      setNote("Собираем список получателей…");
      const created = await createTelegramBroadcast(ready);
      if ("error" in created) {
        setNote(created.error);
        router.refresh();
        return;
      }
      await deliverBroadcast(created.id, setNote);
      setPayload(emptyPayload);
      clearPhotos();
      router.refresh();
    } catch (error) {
      setNote(error instanceof Error ? error.message : "Не удалось отправить рассылку");
      router.refresh();
    } finally {
      setIsSending(false);
    }
  };

  return (
    <div className="broadcast-layout">
      <form className="broadcast-form" onSubmit={handleSend}>
        <label>
          Заголовок
          <input
            value={payload.title}
            maxLength={120}
            onChange={(event) => update("title", event.target.value)}
            placeholder="Новый вечер в четверг"
            required
          />
        </label>

        <label>
          Текст
          <textarea
            value={payload.body}
            maxLength={3500}
            onChange={(event) => update("body", event.target.value)}
            placeholder={"Коротко, что будет и когда.\nЗапись уже открыта."}
            required
          />
        </label>
        <p className="broadcast-note">
          {payload.body.length}/3500. **двойные звёздочки** станут жирным, ссылка пишется так: [афиша](https://rrclub.site).
        </p>

        <div className="broadcast-file">
          <label>
            Картинки, если нужны
            <input
              ref={fileInputRef}
              type="file"
              accept="image/jpeg,image/png,image/webp,image/gif"
              multiple
              onChange={(event) => addPhotos(event.target.files)}
            />
          </label>
          {photos.length ? (
            <button type="button" className="ghost-button broadcast-file-clear" onClick={clearPhotos}>
              Убрать все
            </button>
          ) : null}
        </div>
        <p className="broadcast-note">Одна или до 10. Несколько придут одним альбомом, текст будет у первой.</p>
        {photos.length ? (
          <div className="broadcast-photos">
            {photos.map((photo, index) => (
              <figure key={photo.id}>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={photo.previewUrl} alt="" />
                <button type="button" onClick={() => removePhoto(photo.id)} aria-label={`Убрать картинку ${index + 1}`}>
                  ×
                </button>
              </figure>
            ))}
          </div>
        ) : null}

        <label className="broadcast-check">
          <input
            type="checkbox"
            checked={payload.includeAppButton}
            onChange={(event) => update("includeAppButton", event.target.checked)}
          />
          Кнопка «Открыть приложение»
        </label>

        <div className="broadcast-form-row">
          <label>
            Текст дополнительной кнопки
            <input
              value={payload.linkText}
              maxLength={64}
              onChange={(event) => update("linkText", event.target.value)}
              placeholder="Записаться"
            />
          </label>
          <label>
            Ссылка кнопки
            <input
              value={payload.linkUrl}
              onChange={(event) => update("linkUrl", event.target.value)}
              placeholder="https://..."
              inputMode="url"
            />
          </label>
        </div>

        <label>
          Личка для предпросмотра
          <input
            value={previewUsername}
            onChange={(event) => setPreviewUsername(event.target.value)}
            placeholder="@username"
            autoComplete="off"
          />
        </label>

        <div className="broadcast-actions">
          <button type="button" className="ghost-button" onClick={handlePreview} disabled={!canSubmit}>
            {isPreviewing ? "Отправляем предпросмотр…" : "Предпросмотр в личку"}
          </button>
          <button type="submit" className="primary-button" disabled={!canSubmit || reachable < 1}>
            {isSending ? "Отправляем…" : `Отправить ${peopleLabel(reachable)}`}
          </button>
        </div>
        {note ? <p className="broadcast-note">{note}</p> : null}
      </form>

      <aside className="broadcast-preview" aria-label="Как увидят подписчики">
        <span className="broadcast-note">Так это увидят в Telegram</span>
        {photos.length ? (
          <div className="broadcast-photos">
            {photos.map((photo) => (
              // eslint-disable-next-line @next/next/no-img-element
              <img key={photo.id} src={photo.previewUrl} alt="" />
            ))}
          </div>
        ) : null}
        <strong>{payload.title.trim() || "Заголовок"}</strong>
        <p>{payload.body.trim() || "Текст сообщения"}</p>
        {previewButtons.length ? (
          <div className="broadcast-preview-buttons">
            {previewButtons.map((label) => (
              <span key={label}>{label}</span>
            ))}
          </div>
        ) : null}
      </aside>
    </div>
  );
}
