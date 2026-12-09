import crypto from "crypto";

const API_VERSION = () => process.env.WHATSAPP_API_VERSION || "v23.0";

export const isWhatsAppCloudConfigured = () =>
  !!(process.env.WHATSAPP_ACCESS_TOKEN && process.env.WHATSAPP_PHONE_NUMBER_ID);

export const isWabaConfigured = () =>
  !!(isWhatsAppCloudConfigured() && process.env.WHATSAPP_WABA_ID);

export const canUploadTemplateSample = () =>
  !!(isWabaConfigured() && process.env.WHATSAPP_APP_ID);

const graphFetch = async (path, options = {}) => {
  const res = await fetch(`https://graph.facebook.com/${API_VERSION()}/${path}`, {
    ...options,
    headers: {
      Authorization: `Bearer ${process.env.WHATSAPP_ACCESS_TOKEN}`,
      ...(options.headers || {}),
    },
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data?.error?.error_user_msg || data?.error?.message || `WhatsApp API error (${res.status})`);
  }
  return data;
};

export const safeTokenEqual = (a = "", b = "") => {
  const bufA = Buffer.from(String(a));
  const bufB = Buffer.from(String(b));
  return bufA.length > 0 && bufA.length === bufB.length && crypto.timingSafeEqual(bufA, bufB);
};

/** Verifies Meta X-Hub-Signature-256 header when WHATSAPP_APP_SECRET is configured. */
export const isWebhookSignatureValid = (rawBody, signatureHeader) => {
  const secret = process.env.WHATSAPP_APP_SECRET;
  if (!secret) return true;
  if (!rawBody || !signatureHeader || !String(signatureHeader).startsWith("sha256=")) return false;
  const expected = "sha256=" + crypto.createHmac("sha256", secret).update(rawBody).digest("hex");
  return safeTokenEqual(signatureHeader, expected);
};

// Indian mobile -> 91XXXXXXXXXX (empty string if invalid)
export const toWhatsAppNumber = (mobile) => {
  const digits = String(mobile || "").replace(/\D/g, "");
  if (digits.length === 10 && /^[6-9]/.test(digits)) return `91${digits}`;
  if (digits.length === 12 && /^91[6-9]/.test(digits)) return digits;
  return "";
};

// Template variables cannot contain new lines, tabs or long runs of spaces
const cleanParam = (v, max = 200) =>
  String(v ?? "").replace(/[\r\n\t]+/g, " ").replace(/ {2,}/g, " ").trim().slice(0, max) || "-";

export async function sendTemplateMessage({ to, template, values, imageUrl }) {
  const components = [];

  if (template.imageHeader) {
    if (!imageUrl) throw new Error("This template needs an image");
    components.push({
      type: "header",
      parameters: [{ type: "image", image: { link: imageUrl } }],
    });
  }
  if (template.bodyVars.length) {
    components.push({
      type: "body",
      parameters: template.bodyVars.map((key) => ({ type: "text", text: cleanParam(values[key]) })),
    });
  }

  return graphFetch(`${process.env.WHATSAPP_PHONE_NUMBER_ID}/messages`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      messaging_product: "whatsapp",
      to,
      type: "template",
      template: { name: template.name, language: { code: template.language }, components },
    }),
  }).then((data) => data?.messages?.[0]?.id || null);
}

/** Lists all templates from the connected WhatsApp Business Account. */
export async function fetchMetaTemplates() {
  if (!isWabaConfigured()) return [];
  const fields = "id,name,status,category,language,components,rejected_reason";
  const data = await graphFetch(`${process.env.WHATSAPP_WABA_ID}/message_templates?fields=${fields}&limit=100`);
  return Array.isArray(data?.data) ? data.data : [];
}

/** Uploads a sample poster image to Meta Resumable Upload API and returns header_handle. */
export async function uploadTemplateSampleMedia(buffer, mimeType, fileName = "sample.jpg") {
  if (!canUploadTemplateSample()) {
    throw new Error("WHATSAPP_APP_ID is required on the server to upload template header images");
  }
  const session = await graphFetch(`${process.env.WHATSAPP_APP_ID}/uploads`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      file_length: buffer.length,
      file_type: mimeType,
      file_name: fileName,
    }),
  });
  if (!session?.id) throw new Error("Failed to initiate Meta media upload session");

  const uploadRes = await graphFetch(session.id, {
    method: "POST",
    headers: { file_offset: "0" },
    body: buffer,
  });
  if (!uploadRes?.h) throw new Error("Meta did not return a header_handle for the sample image");
  return uploadRes.h;
}

/** Submits a new WhatsApp template to Meta for approval. */
export async function createMetaTemplate({
  name,
  language = "en",
  category = "MARKETING",
  bodyText,
  bodyExamples = [],
  footerText = "",
  headerHandle = "",
}) {
  if (!isWabaConfigured()) {
    throw new Error("WHATSAPP_WABA_ID is not configured on the server");
  }

  const components = [];
  if (headerHandle) {
    components.push({
      type: "HEADER",
      format: "IMAGE",
      example: { header_handle: [headerHandle] },
    });
  }

  const bodyComp = { type: "BODY", text: bodyText };
  if (bodyExamples.length > 0) {
    bodyComp.example = { body_text: [bodyExamples] };
  }
  components.push(bodyComp);

  if (footerText && footerText.trim()) {
    components.push({ type: "FOOTER", text: footerText.trim().slice(0, 60) });
  }

  return graphFetch(`${process.env.WHATSAPP_WABA_ID}/message_templates`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      name,
      language,
      category: String(category || "MARKETING").toUpperCase(),
      components,
    }),
  });
}

/** Deletes a WhatsApp template by name from Meta. */
export async function deleteMetaTemplate(name) {
  if (!isWabaConfigured()) throw new Error("WHATSAPP_WABA_ID is not configured on the server");
  return graphFetch(`${process.env.WHATSAPP_WABA_ID}/message_templates?name=${encodeURIComponent(name)}`, {
    method: "DELETE",
  });
}