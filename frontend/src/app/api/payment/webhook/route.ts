import { NextResponse } from "next/server";
import crypto from "crypto";

import { getSupabaseAdminClient } from "@/lib/supabase/server";
import { confirmTBankPayment } from "@/lib/tbank/confirm-payment";
import { isTochkaPaidStatus, readTochkaWebhook } from "@/lib/tochka/client";

export async function POST(request: Request) {
  try {
    const raw = await request.text();
    const trimmed = raw.trim();
    if (trimmed.startsWith("{")) {
      return handleTbankWebhook(trimmed);
    }

    return handleTochkaWebhook(trimmed);
  } catch (error) {
    console.error("Webhook processing error:", error);
    return new NextResponse("Internal Server Error", { status: 500 });
  }
}

async function handleTochkaWebhook(raw: string) {
  const payload = await readTochkaWebhook(raw);
  if (!payload) {
    console.error("Invalid Tochka webhook signature");
    return new NextResponse("Invalid Token", { status: 400 });
  }

  console.log("Tochka webhook received", {
    webhookType: payload.webhookType,
    operationId: payload.operationId,
    orderId: payload.orderId,
    status: payload.status,
  });

  if (payload.webhookType && payload.webhookType !== "acquiringInternetPayment") {
    return new NextResponse("OK", { status: 200 });
  }

  if (!isTochkaPaidStatus(payload.status) || !payload.operationId) {
    return new NextResponse("OK", { status: 200 });
  }

  const result = await confirmTBankPayment({
    paymentId: payload.operationId,
    orderId: payload.orderId,
    amountKopecks: payload.amountKopecks,
    reason: "Точка подтвердила оплату",
  });

  if (!result.ok && result.error !== "payment_not_found") {
    console.error("Tochka payment confirmation failed:", result.error);
    return new NextResponse("Temporary error", { status: 500 });
  }

  return new NextResponse("OK", { status: 200 });
}

async function handleTbankWebhook(raw: string) {
  const payload = JSON.parse(raw) as {
    Token?: string;
    Status?: string;
    PaymentId?: string | number;
    OrderId?: string;
    Amount?: number;
    Data?: Record<string, string>;
  };
  console.log("T-Bank webhook received:", { OrderId: payload.OrderId, Status: payload.Status, PaymentId: payload.PaymentId });

  const password = process.env.TBANK_PASSWORD || "";
  const { Token, ...dataWithoutToken } = payload;
  const dataWithPassword: Record<string, unknown> = {
    ...dataWithoutToken,
    Password: password,
  };
  const keys = Object.keys(dataWithPassword).filter(
    (key) =>
      dataWithPassword[key] !== undefined &&
      dataWithPassword[key] !== null &&
      typeof dataWithPassword[key] !== "object",
  );

  keys.sort();
  const valuesString = keys.map((key) => String(dataWithPassword[key])).join("");
  const calculatedToken = crypto.createHash("sha256").update(valuesString).digest("hex");

  if (!Token || calculatedToken !== Token) {
    console.error("Invalid token from T-Bank webhook");
    return new NextResponse("Invalid Token", { status: 400 });
  }

  if (payload.Status === "CONFIRMED") {
    const supabase = getSupabaseAdminClient();
    if (supabase) {
      await confirmTBankPayment({
        paymentId: String(payload.PaymentId),
        orderId: payload.OrderId ? String(payload.OrderId) : null,
        amountKopecks: typeof payload.Amount === "number" ? payload.Amount : null,
        data: payload.Data ?? null,
      });
    }
  } else if (payload.Status === "REJECTED" || payload.Status === "CANCELED") {
    const supabase = getSupabaseAdminClient();
    if (supabase && payload.PaymentId) {
      await supabase
        .from("payments")
        .update({ status: "Отклонен" })
        .eq("external_payment_id", String(payload.PaymentId));
    }
  }

  return new NextResponse("OK", { status: 200 });
}
