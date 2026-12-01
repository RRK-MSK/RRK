import "server-only";

import crypto from "crypto";
import fs from "fs";
import https from "https";
import path from "path";

import { russianTrustedCaBundle } from "@/lib/tbank/russian-ca-bundle";

const API_URL = (process.env.TOCHKA_API_URL || "https://enter.tochka.com/uapi").replace(/\/$/, "");
const PUBLIC_KEY_URL = "https://enter.tochka.com/doc/openapi/static/keys/public";
const PAID_STATUS = "APPROVED";

type JsonObject = Record<string, unknown>;
type PaymentMode = "card" | "sbp";

type AcquiringContext = {
  customerCode: string;
  merchantId: string;
  paymentModes: string[];
};

export type TochkaPaymentRequest = {
  orderId: string;
  amountKopecks: number;
  purpose: string;
  redirectUrl: string;
  failRedirectUrl: string;
  paymentMode: PaymentMode;
};

export type TochkaPaymentResult =
  | { ok: true; operationId: string; paymentLink: string }
  | { ok: false; message: string };

export type TochkaPaymentState = {
  operationId: string;
  status: string | null;
  amountKopecks: number | null;
  orderId: string | null;
};

type TochkaWebhookClaims = {
  webhookType: string | null;
  operationId: string | null;
  orderId: string | null;
  status: string | null;
  amountKopecks: number | null;
};

let httpsAgent: https.Agent | null = null;
let acquiringContextPromise: Promise<AcquiringContext> | null = null;
let publicKeyPromise: Promise<crypto.KeyObject> | null = null;
let webhookReady = false;
let webhookRetryAt = 0;

function siteUrl() {
  return (process.env.NEXT_PUBLIC_SITE_URL || "https://rrclub.site").replace(/\/$/, "");
}

function createHttpsAgent() {
  if (httpsAgent) {
    return httpsAgent;
  }

  const candidates = [
    path.join(process.cwd(), "certs", "russian-trusted-ca-bundle.pem"),
    path.join(process.cwd(), "frontend", "certs", "russian-trusted-ca-bundle.pem"),
  ];
  let ca = russianTrustedCaBundle;

  for (const candidate of candidates) {
    try {
      if (!fs.existsSync(candidate)) continue;
      const file = fs.readFileSync(candidate, "utf8").trim();
      if (file) {
        ca = file;
        break;
      }
    } catch (error) {
      console.error("Failed to read Russian CA bundle, using the embedded one:", error);
    }
  }

  httpsAgent = new https.Agent({ ca });
  return httpsAgent;
}

function requestText(url: string, method: string, headers: Record<string, string>, body?: string, timeoutMs = 15000) {
  return new Promise<{ status: number; text: string }>((resolve, reject) => {
    const request = https.request(
      url,
      {
        method,
        headers,
        agent: createHttpsAgent(),
      },
      (response) => {
        let text = "";
        response.setEncoding("utf8");
        response.on("data", (chunk) => {
          text += chunk;
        });
        response.on("end", () => {
          resolve({ status: response.statusCode || 0, text });
        });
      },
    );

    request.setTimeout(timeoutMs, () => {
      request.destroy(new Error(`Tochka request timed out: ${method} ${url}`));
    });
    request.on("error", reject);
    if (body) request.write(body);
    request.end();
  });
}

function parseJson(text: string): JsonObject | null {
  if (!text) return null;
  try {
    const parsed = JSON.parse(text) as unknown;
    return parsed && typeof parsed === "object" ? parsed as JsonObject : null;
  } catch {
    return null;
  }
}

function apiErrorMessage(body: JsonObject | null) {
  const errors = body?.Errors;
  if (Array.isArray(errors)) {
    for (const item of errors) {
      if (!item || typeof item !== "object") continue;
      const message = (item as JsonObject).message;
      if (typeof message === "string" && message.trim()) return message.trim();
    }
  }

  const message = body?.message;
  if (typeof message === "string" && message.trim()) return message.trim();
  return "Точка не приняла запрос";
}

async function apiRequest(pathname: string, method: string, payload?: JsonObject) {
  const jwt = process.env.TOCHKA_JWT?.trim();
  if (!jwt) {
    throw new Error("TOCHKA_JWT is not configured");
  }

  const body = payload ? JSON.stringify(payload) : undefined;
  const response = await requestText(`${API_URL}${pathname}`, method, {
    Accept: "application/json",
    Authorization: `Bearer ${jwt}`,
    ...(body
      ? {
          "Content-Type": "application/json",
          "Content-Length": String(Buffer.byteLength(body)),
        }
      : {}),
  }, body);

  return {
    status: response.status,
    body: parseJson(response.text),
  };
}

function asString(value: unknown) {
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

function amountToKopecks(value: unknown) {
  const amount = typeof value === "number" ? value : typeof value === "string" ? Number(value) : NaN;
  if (!Number.isFinite(amount)) return null;
  return Math.round(amount * 100);
}

function kopecksToRubles(kopecks: number) {
  return Number((Math.round(kopecks) / 100).toFixed(2));
}

async function loadAcquiringContext(): Promise<AcquiringContext> {
  const configuredCustomerCode = process.env.TOCHKA_CUSTOMER_CODE?.trim();
  const configuredMerchantId = process.env.TOCHKA_MERCHANT_ID?.trim();

  const customers = await apiRequest("/open-banking/v1.0/customers", "GET");
  if (customers.status !== 200) {
    throw new Error(apiErrorMessage(customers.body));
  }

  const customerList = (customers.body?.Data as JsonObject | undefined)?.Customer;
  const customersArray = Array.isArray(customerList) ? customerList : [];
  const business = customersArray.find((item) => {
    if (!item || typeof item !== "object") return false;
    const customer = item as JsonObject;
    return customer.customerType === "Business"
      && (!configuredCustomerCode || customer.customerCode === configuredCustomerCode);
  }) as JsonObject | undefined;
  const customerCode = asString(business?.customerCode) || configuredCustomerCode;
  if (!customerCode) {
    throw new Error("У JWT Точки нет клиента с типом Business");
  }

  const retailers = await apiRequest(`/acquiring/v1.0/retailers?customerCode=${encodeURIComponent(customerCode)}`, "GET");
  if (retailers.status !== 200) {
    throw new Error(apiErrorMessage(retailers.body));
  }

  const retailerList = (retailers.body?.Data as JsonObject | undefined)?.Retailer;
  const retailersArray = (Array.isArray(retailerList) ? retailerList : []).filter((item): item is JsonObject => {
    return Boolean(item && typeof item === "object");
  });
  const active = retailersArray.filter((item) => item.status === "REG" && item.isActive === true && asString(item.merchantId));
  const selected = active.find((item) => asString(item.merchantId) === configuredMerchantId)
    ?? active.find((item) => (asString(item.url) || "").includes("rrclub.site"))
    ?? active[0];

  const merchantId = asString(selected?.merchantId);
  if (!merchantId) {
    throw new Error("В Точке нет активной торговой точки интернет-эквайринга");
  }

  const paymentModes = Array.isArray(selected?.paymentModes)
    ? selected.paymentModes.filter((mode): mode is string => typeof mode === "string")
    : [];

  return { customerCode, merchantId, paymentModes };
}

function acquiringContext() {
  if (!acquiringContextPromise) {
    acquiringContextPromise = loadAcquiringContext().catch((error) => {
      acquiringContextPromise = null;
      throw error;
    });
  }

  return acquiringContextPromise;
}

async function ensureTochkaWebhook() {
  if (webhookReady || Date.now() < webhookRetryAt) return;

  const clientId = process.env.TOCHKA_CLIENT_ID?.trim();
  if (!clientId) {
    console.error("TOCHKA_CLIENT_ID is not configured, payment webhook was not registered");
    webhookRetryAt = Date.now() + 15 * 60 * 1000;
    return;
  }

  const url = `${siteUrl()}/api/payment/webhook`;
  try {
    const current = await apiRequest(`/webhook/v1.0/${encodeURIComponent(clientId)}`, "GET");
    const data = current.body?.Data as JsonObject | undefined;
    const currentUrl = asString(data?.url);
    const currentEvents = Array.isArray(data?.webhooksList)
      ? data.webhooksList.filter((item): item is string => typeof item === "string")
      : [];

    if (current.status === 200 && currentUrl === url && currentEvents.includes("acquiringInternetPayment")) {
      webhookReady = true;
      return;
    }

    const payload = {
      url,
      webhooksList: Array.from(new Set([...currentEvents, "acquiringInternetPayment"])),
    };
    const method = current.status === 200 ? "POST" : "PUT";
    const saved = await apiRequest(`/webhook/v1.0/${encodeURIComponent(clientId)}`, method, payload);
    if (saved.status >= 200 && saved.status < 300) {
      webhookReady = true;
      console.log("Tochka acquiring webhook is registered", { url });
      return;
    }

    webhookRetryAt = Date.now() + 15 * 60 * 1000;
    console.error("Tochka webhook registration failed", saved.status, apiErrorMessage(saved.body));
  } catch (error) {
    webhookRetryAt = Date.now() + 15 * 60 * 1000;
    console.error("Tochka webhook registration failed:", error);
  }
}

export async function createTochkaPayment(request: TochkaPaymentRequest): Promise<TochkaPaymentResult> {
  try {
    if (!process.env.TOCHKA_JWT?.trim()) {
      return { ok: false, message: "TOCHKA_JWT is not configured" };
    }

    await ensureTochkaWebhook();
    const context = await acquiringContext();
    if (context.paymentModes.length > 0 && !context.paymentModes.includes(request.paymentMode)) {
      return { ok: false, message: `Способ оплаты ${request.paymentMode} не подключён в Точке` };
    }

    const response = await apiRequest("/acquiring/v1.0/payments", "POST", {
      Data: {
        customerCode: context.customerCode,
        merchantId: context.merchantId,
        amount: kopecksToRubles(request.amountKopecks),
        purpose: request.purpose.slice(0, 140),
        paymentMode: [request.paymentMode],
        redirectUrl: request.redirectUrl,
        failRedirectUrl: request.failRedirectUrl,
        paymentLinkId: request.orderId.slice(0, 45),
        preAuthorization: false,
      },
    });
    const data = response.body?.Data as JsonObject | undefined;
    const operationId = asString(data?.operationId);
    const paymentLink = asString(data?.paymentLink);

    if (response.status < 200 || response.status >= 300 || !operationId || !paymentLink) {
      return { ok: false, message: apiErrorMessage(response.body) };
    }

    return { ok: true, operationId, paymentLink };
  } catch (error) {
    const message = error instanceof Error ? error.message : "Не удалось создать платёж в Точке";
    return { ok: false, message };
  }
}

function readOperation(data: JsonObject | undefined): JsonObject | null {
  if (!data) return null;
  const operation = data.Operation;
  if (Array.isArray(operation)) {
    const first = operation[0];
    return first && typeof first === "object" ? first as JsonObject : null;
  }
  if (operation && typeof operation === "object") return operation as JsonObject;
  if (asString(data.operationId) || asString(data.status)) return data;
  return null;
}

export async function getTochkaPayment(operationId: string): Promise<TochkaPaymentState> {
  const response = await apiRequest(`/acquiring/v1.0/payments/${encodeURIComponent(operationId)}`, "GET");
  if (response.status < 200 || response.status >= 300) {
    throw new Error(apiErrorMessage(response.body));
  }

  const operation = readOperation(response.body?.Data as JsonObject | undefined);
  if (!operation) {
    throw new Error("Точка не вернула операцию платежа");
  }

  return {
    operationId: asString(operation.operationId) || operationId,
    status: asString(operation.status),
    amountKopecks: amountToKopecks(operation.amount),
    orderId: asString(operation.paymentLinkId),
  };
}

export function isTochkaPaidStatus(status: string | null | undefined) {
  return status === PAID_STATUS;
}

async function tochkaPublicKey() {
  if (!publicKeyPromise) {
    publicKeyPromise = requestText(PUBLIC_KEY_URL, "GET", { Accept: "application/json" })
      .then((response) => {
        if (response.status < 200 || response.status >= 300) {
          throw new Error(`Tochka public key request failed: ${response.status}`);
        }
        const parsed = JSON.parse(response.text) as JsonObject & { keys?: JsonObject[] };
        const jwk = parsed.kty === "RSA" ? parsed : parsed.keys?.find((item) => item.kty === "RSA");
        if (!jwk) {
          throw new Error("Tochka public key has an unexpected format");
        }
        return crypto.createPublicKey({ key: jwk as crypto.JsonWebKey, format: "jwk" });
      })
      .catch((error) => {
        publicKeyPromise = null;
        throw error;
      });
  }

  return publicKeyPromise;
}

function decodeJwtPart(value: string) {
  return JSON.parse(Buffer.from(value, "base64url").toString("utf8")) as JsonObject;
}

export async function readTochkaWebhook(rawBody: string): Promise<TochkaWebhookClaims | null> {
  try {
    const token = rawBody.trim().replace(/^"|"$/g, "");
    const parts = token.split(".");
    if (parts.length !== 3) return null;

    const header = decodeJwtPart(parts[0]);
    if (header.alg !== "RS256") return null;

    const verifier = crypto.createVerify("RSA-SHA256");
    verifier.update(`${parts[0]}.${parts[1]}`);
    verifier.end();
    const signature = Buffer.from(parts[2], "base64url");
    const valid = verifier.verify(await tochkaPublicKey(), signature);
    if (!valid) return null;

    let claims = decodeJwtPart(parts[1]);
    const nested = claims.data;
    if (typeof nested === "string") {
      const parsed = JSON.parse(nested) as unknown;
      if (parsed && typeof parsed === "object") claims = { ...claims, ...(parsed as JsonObject) };
    } else if (nested && typeof nested === "object") {
      claims = { ...claims, ...(nested as JsonObject) };
    }

    return {
      webhookType: asString(claims.webhookType),
      operationId: asString(claims.operationId),
      orderId: asString(claims.paymentLinkId),
      status: asString(claims.status),
      amountKopecks: amountToKopecks(claims.amount),
    };
  } catch (error) {
    console.error("Failed to decode Tochka webhook:", error);
    return null;
  }
}
