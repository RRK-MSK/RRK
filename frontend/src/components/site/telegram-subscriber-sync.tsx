"use client";

import { useEffect } from "react";

let registration: Promise<void> | null = null;

type TelegramWindow = Window & {
  Telegram?: { WebApp?: { initData?: string } };
};

export function TelegramSubscriberSync() {
  useEffect(() => {
    let attempts = 0;
    let timer = 0;

    const register = (initData: string) => {
      if (registration) {
        return;
      }

      registration = fetch("/api/telegram/register", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ initData }),
      })
        .then((response) => {
          if (!response.ok) {
            registration = null;
          }
        })
        .catch(() => {
          registration = null;
        });
    };

    const tryRegister = () => {
      const webApp = (window as TelegramWindow).Telegram?.WebApp;
      if (webApp) {
        if (webApp.initData) {
          register(webApp.initData);
        }
        return;
      }

      attempts += 1;
      if (attempts < 15) {
        timer = window.setTimeout(tryRegister, 200);
      }
    };

    tryRegister();
    return () => window.clearTimeout(timer);
  }, []);

  return null;
}
