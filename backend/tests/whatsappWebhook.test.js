import { describe, it, mock, afterEach } from "node:test";
import assert from "node:assert/strict";
import crypto from "crypto";
import { ExpoLead } from "../src/models/ExpoLead.js";
import { Company } from "../src/models/Company.js";
import { verifyWebhook, receiveWebhook, compileTemplateBody, syncTemplatesWithMeta, removeWhatsAppTemplate } from "../src/controllers/expoController.js";
import { isWebhookSignatureValid } from "../src/services/whatsappCloudService.js";

function createMockRes() {
  return {
    statusCode: 200,
    contentType: null,
    body: null,
    status(code) {
      this.statusCode = code;
      return this;
    },
    type(ct) {
      this.contentType = ct;
      return this;
    },
    send(payload) {
      this.body = payload;
      return this;
    },
    json(payload) {
      this.body = payload;
      return this;
    },
    sendStatus(code) {
      this.statusCode = code;
      return this;
    },
  };
}

describe("WhatsApp Cloud Webhook", () => {
  const originalVerifyToken = process.env.WHATSAPP_WEBHOOK_VERIFY_TOKEN;
  const originalAppSecret = process.env.WHATSAPP_APP_SECRET;

  afterEach(() => {
    mock.restoreAll();
    if (originalVerifyToken === undefined) delete process.env.WHATSAPP_WEBHOOK_VERIFY_TOKEN;
    else process.env.WHATSAPP_WEBHOOK_VERIFY_TOKEN = originalVerifyToken;
    if (originalAppSecret === undefined) delete process.env.WHATSAPP_APP_SECRET;
    else process.env.WHATSAPP_APP_SECRET = originalAppSecret;
  });

  describe("verifyWebhook (GET)", () => {
    it("returns 500 when WHATSAPP_WEBHOOK_VERIFY_TOKEN is not configured", () => {
      delete process.env.WHATSAPP_WEBHOOK_VERIFY_TOKEN;
      const res = createMockRes();
      verifyWebhook({ query: { "hub.mode": "subscribe", "hub.verify_token": "abc", "hub.challenge": "123" } }, res);
      assert.strictEqual(res.statusCode, 500);
    });

    it("echoes hub.challenge as plain text on valid verification", () => {
      process.env.WHATSAPP_WEBHOOK_VERIFY_TOKEN = "laxmi_verify_secret";
      const res = createMockRes();
      verifyWebhook(
        {
          query: {
            "hub.mode": "subscribe",
            "hub.verify_token": "laxmi_verify_secret",
            "hub.challenge": "987654321",
          },
        },
        res
      );
      assert.strictEqual(res.statusCode, 200);
      assert.strictEqual(res.contentType, "text/plain");
      assert.strictEqual(res.body, "987654321");
    });

    it("returns 403 when token or mode is invalid", () => {
      process.env.WHATSAPP_WEBHOOK_VERIFY_TOKEN = "laxmi_verify_secret";
      const resBadToken = createMockRes();
      verifyWebhook(
        { query: { "hub.mode": "subscribe", "hub.verify_token": "wrong", "hub.challenge": "111" } },
        resBadToken
      );
      assert.strictEqual(resBadToken.statusCode, 403);

      const resBadMode = createMockRes();
      verifyWebhook(
        { query: { "hub.mode": "unsubscribe", "hub.verify_token": "laxmi_verify_secret", "hub.challenge": "111" } },
        resBadMode
      );
      assert.strictEqual(resBadMode.statusCode, 403);
    });
  });

  describe("isWebhookSignatureValid", () => {
    it("validates X-Hub-Signature-256 when WHATSAPP_APP_SECRET is set", () => {
      process.env.WHATSAPP_APP_SECRET = "my_app_secret";
      const raw = Buffer.from(JSON.stringify({ object: "whatsapp_business_account" }));
      const validSig = "sha256=" + crypto.createHmac("sha256", "my_app_secret").update(raw).digest("hex");

      assert.strictEqual(isWebhookSignatureValid(raw, validSig), true);
      assert.strictEqual(isWebhookSignatureValid(raw, "sha256=deadbeef"), false);
      assert.strictEqual(isWebhookSignatureValid(raw, undefined), false);
    });
  });

  describe("receiveWebhook (POST)", () => {
    it("updates delivery status without downgrading read -> delivered, and logs failures", async () => {
      delete process.env.WHATSAPP_APP_SECRET;
      const updates = [];
      const fakeLead = {
        extraData: { whatsappMessageId: "wamid.123", whatsappStatus: "sent" },
        async update(patch) {
          this.extraData = patch.extraData;
          updates.push(patch.extraData);
        },
      };

      mock.method(ExpoLead, "findAll", async () => [fakeLead]);

      const res1 = createMockRes();
      await receiveWebhook(
        {
          headers: {},
          body: {
            entry: [{
              changes: [{
                value: {
                  statuses: [
                    { id: "wamid.123", status: "read", timestamp: "1765276800", recipient_id: "919822456789" },
                    { id: "wamid.123", status: "delivered", timestamp: "1765276700", recipient_id: "919822456789" },
                  ],
                },
              }],
            }],
          },
        },
        res1,
        () => {}
      );

      assert.strictEqual(res1.statusCode, 200);
      assert.strictEqual(updates.length, 1);
      assert.strictEqual(fakeLead.extraData.whatsappStatus, "read");

      const res2 = createMockRes();
      await receiveWebhook(
        {
          headers: {},
          body: {
            entry: [{
              changes: [{
                value: {
                  statuses: [{
                    id: "wamid.123",
                    status: "failed",
                    timestamp: "1765276900",
                    recipient_id: "919822456789",
                    errors: [{ title: "Recipient not on WhatsApp" }],
                  }],
                },
              }],
            }],
          },
        },
        res2,
        () => {}
      );

      assert.strictEqual(res2.statusCode, 200);
      assert.strictEqual(fakeLead.extraData.whatsappStatus, "failed");
      assert.strictEqual(fakeLead.extraData.whatsappError, "Recipient not on WhatsApp");
    });

    it("marks whatsappConsent false when a lead replies STOP", async () => {
      delete process.env.WHATSAPP_APP_SECRET;
      const fakeLead = {
        extraData: { whatsappConsent: true },
        async update(patch) {
          this.extraData = patch.extraData;
        },
      };
      mock.method(ExpoLead, "findAll", async () => [fakeLead]);

      const res = createMockRes();
      await receiveWebhook(
        {
          headers: {},
          body: {
            entry: [{
              changes: [{
                value: {
                  messages: [{ from: "919822456789", type: "text", text: { body: "stop" }, timestamp: "1765277000" }],
                },
              }],
            }],
          },
        },
        res,
        () => {}
      );

      assert.strictEqual(res.statusCode, 200);
      assert.strictEqual(fakeLead.extraData.whatsappConsent, false);
      assert.ok(fakeLead.extraData.whatsappOptOutAt);
    });

    it("updates stored template status when Meta sends message_template_status_update", async () => {
      delete process.env.WHATSAPP_APP_SECRET;
      const fakeCompany = {
        extraData: {
          whatsappTemplates: {
            "winter_offer:en": { id: "winter_offer:en", name: "winter_offer", label: "Winter Offer", language: "en", status: "PENDING" },
          },
        },
        async update(patch) {
          this.extraData = patch.extraData;
        },
      };
      mock.method(Company, "findOrCreate", async () => [fakeCompany, false]);

      const res = createMockRes();
      await receiveWebhook(
        {
          headers: {},
          body: {
            entry: [{
              changes: [{
                field: "message_template_status_update",
                value: {
                  event: "APPROVED",
                  message_template_id: 998877,
                  message_template_name: "winter_offer",
                  message_template_language: "en",
                  reason: "NONE",
                },
              }],
            }],
          },
        },
        res,
        () => {}
      );

      assert.strictEqual(res.statusCode, 200);
      assert.strictEqual(fakeCompany.extraData.whatsappTemplates["winter_offer:en"].status, "APPROVED");
      assert.strictEqual(fakeCompany.extraData.whatsappTemplates["winter_offer:en"].metaId, "998877");
    });
  });

  describe("compileTemplateBody", () => {
    it("translates friendly {{name}} variables into Meta positional placeholders with samples", () => {
      const compiled = compileTemplateBody(
        "Namaskar {{name}} ji from {{village}}! Hi {{name}}, call {{companyPhone}} for {{expoName}}."
      );
      assert.strictEqual(
        compiled.metaBodyText,
        "Namaskar {{1}} ji from {{2}}! Hi {{1}}, call {{3}} for {{4}}."
      );
      assert.deepStrictEqual(compiled.bodyVars, ["name", "village", "companyPhone", "expoName"]);
      assert.strictEqual(compiled.bodyExamples.length, 4);
      assert.ok(compiled.previewText.includes("{{name}}"));
    });
  });

  describe("template deletion sync", () => {
    const origWaba = process.env.WHATSAPP_WABA_ID;
    const origToken = process.env.WHATSAPP_ACCESS_TOKEN;
    const origPhone = process.env.WHATSAPP_PHONE_NUMBER_ID;

    afterEach(() => {
      if (origWaba === undefined) delete process.env.WHATSAPP_WABA_ID; else process.env.WHATSAPP_WABA_ID = origWaba;
      if (origToken === undefined) delete process.env.WHATSAPP_ACCESS_TOKEN; else process.env.WHATSAPP_ACCESS_TOKEN = origToken;
      if (origPhone === undefined) delete process.env.WHATSAPP_PHONE_NUMBER_ID; else process.env.WHATSAPP_PHONE_NUMBER_ID = origPhone;
    });

    it("prunes templates from CRM when deleted on Meta (even if 0 templates remain)", async () => {
      process.env.WHATSAPP_WABA_ID = "1405203801451949";
      process.env.WHATSAPP_ACCESS_TOKEN = "test_token";
      process.env.WHATSAPP_PHONE_NUMBER_ID = "1423208400880877";

      const fakeCompany = {
        extraData: {
          whatsappTemplates: {
            "winter_silage_offer:en": { id: "winter_silage_offer:en", name: "winter_silage_offer", status: "PENDING" },
          },
        },
        async update(patch) {
          this.extraData = patch.extraData;
        },
      };
      mock.method(Company, "findOrCreate", async () => [fakeCompany, false]);
      mock.method(globalThis, "fetch", async () => ({
        ok: true,
        status: 200,
        json: async () => ({ data: [] }),
      }));

      const synced = await syncTemplatesWithMeta();
      assert.strictEqual(synced.templates.length, 0);
      assert.deepStrictEqual(fakeCompany.extraData.whatsappTemplates, {});
    });

    it("deletes from CRM even if Meta reports template already deleted", async () => {
      process.env.WHATSAPP_WABA_ID = "1405203801451949";
      process.env.WHATSAPP_ACCESS_TOKEN = "test_token";
      process.env.WHATSAPP_PHONE_NUMBER_ID = "1423208400880877";

      const fakeCompany = {
        extraData: {
          whatsappTemplates: {
            "winter_silage_offer:en": { id: "winter_silage_offer:en", name: "winter_silage_offer", status: "PENDING" },
          },
        },
        async update(patch) {
          this.extraData = patch.extraData;
        },
      };
      mock.method(Company, "findOrCreate", async () => [fakeCompany, false]);
      mock.method(globalThis, "fetch", async () => ({
        ok: false,
        status: 400,
        json: async () => ({ error: { message: "Message template not found" } }),
      }));

      const res = createMockRes();
      await removeWhatsAppTemplate({ params: { name: "winter_silage_offer" } }, res, () => {});
      assert.strictEqual(res.statusCode, 200);
      assert.deepStrictEqual(fakeCompany.extraData.whatsappTemplates, {});
    });
  });
});
