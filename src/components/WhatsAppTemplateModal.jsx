import React, { useState, useRef, useEffect } from "react";
import {
  X, Plus, RefreshCw, CheckCircle2, Clock, AlertCircle,
  Send, Trash2, Image as ImageIcon, Sparkles
} from "lucide-react";
import { renderWhatsAppMessage } from "../services/whatsappService";
import { createWhatsAppTemplate, deleteWhatsAppTemplate } from "../services/expoApi";

const FRIENDLY_VARS = [
  { token: "{{name}}", label: "+ Customer Name" },
  { token: "{{village}}", label: "+ Village" },
  { token: "{{expoName}}", label: "+ Expo Name" },
  { token: "{{remark}}", label: "+ Inquiry Note" },
  { token: "{{companyPhone}}", label: "+ Your Phone" },
];

const DEFAULT_BODY =
  "Namaskar {{name}} ji! Thank you for visiting LAXMI ENTERPRISES at {{expoName}}. Special cattle feed & dairy supply offer is now open for {{village}}. Note: {{remark}}. Call {{companyPhone}} for wholesale rates.";

const SAMPLE_PREVIEW_LEAD = {
  name: "Ramesh Patil",
  village: "Zalta",
  expoName: "Agri Expo 2026",
  remark: "Cattle feed wholesale rates",
};

const statusBadge = (status = "") => {
  const s = String(status).toUpperCase();
  if (s === "APPROVED") {
    return { label: "Approved • Ready to Send", bg: "rgba(16, 185, 129, 0.12)", color: "#059669", Icon: CheckCircle2 };
  }
  if (s === "REJECTED") {
    return { label: "Rejected by Meta", bg: "rgba(239, 68, 68, 0.12)", color: "#dc2626", Icon: AlertCircle };
  }
  return { label: s === "PENDING" ? "Under Meta Review (Pending)" : s || "Pending", bg: "rgba(245, 158, 11, 0.12)", color: "#d97706", Icon: Clock };
};

export default function WhatsAppTemplateModal({
  isOpen,
  onClose,
  templates = [],
  wabaConfigured = false,
  canCreateImageTemplate = false,
  company = {},
  onRefreshTemplates,
  onTemplateDeleted,
  onUseTemplate,
  showToast,
}) {
  const [tab, setTab] = useState("list"); // "list" | "create"
  const [refreshing, setRefreshing] = useState(false);

  // Create form state
  const [title, setTitle] = useState("");
  const [category, setCategory] = useState("MARKETING");
  const [language, setLanguage] = useState("en");
  const [bodyText, setBodyText] = useState(DEFAULT_BODY);
  const [footerText, setFooterText] = useState("Reply STOP to opt out");
  const [imageFile, setImageFile] = useState(null);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState("");
  const [deletingName, setDeletingName] = useState("");

  const textareaRef = useRef(null);
  const fileRef = useRef(null);

  useEffect(() => {
    if (!isOpen) return;
    setErrorMsg("");
    setTab(templates.length === 0 && wabaConfigured ? "create" : "list");
  }, [isOpen, templates.length, wabaConfigured]);

  if (!isOpen) return null;

  const insertVar = (token) => {
    const el = textareaRef.current;
    if (!el) {
      setBodyText((prev) => `${prev} ${token}`);
      return;
    }
    const start = el.selectionStart ?? bodyText.length;
    const end = el.selectionEnd ?? bodyText.length;
    const next = bodyText.slice(0, start) + token + bodyText.slice(end);
    setBodyText(next);
    requestAnimationFrame(() => {
      el.focus();
      el.setSelectionRange(start + token.length, start + token.length);
    });
  };

  const handleRefresh = async () => {
    if (!onRefreshTemplates || refreshing) return;
    setRefreshing(true);
    try {
      await onRefreshTemplates(true);
    } finally {
      setRefreshing(false);
    }
  };

  const handleCreate = async (e) => {
    e.preventDefault();
    setErrorMsg("");
    if (title.trim().length < 3) {
      setErrorMsg("Please enter a short template name (at least 3 letters).");
      return;
    }
    if (bodyText.trim().length < 10) {
      setErrorMsg("Please write your offer or follow-up message.");
      return;
    }

    setSubmitting(true);
    try {
      const created = await createWhatsAppTemplate(
        {
          title: title.trim(),
          category,
          language,
          bodyText: bodyText.trim(),
          footerText: footerText.trim(),
        },
        imageFile
      );
      showToast?.(`✓ "${created?.label || title}" sent to Meta for verification! You will be notified once approved.`);
      setTitle("");
      setImageFile(null);
      setTab("list");
      await onRefreshTemplates?.(false);
    } catch (err) {
      setErrorMsg(err.message || "Could not submit template to Meta.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleDelete = async (tpl) => {
    if (!window.confirm(`Delete template "${tpl.label || tpl.name}" from Meta and this CRM?`)) return;
    setDeletingName(tpl.name);
    try {
      await deleteWhatsAppTemplate(tpl.name);
      onTemplateDeleted?.(tpl.name);
      showToast?.(`✓ Deleted template "${tpl.label || tpl.name}"`);
      await onRefreshTemplates?.(false);
    } catch (err) {
      showToast?.(`⚠ ${err.message}`);
    } finally {
      setDeletingName("");
    }
  };

  const previewRendered = renderWhatsAppMessage(bodyText, SAMPLE_PREVIEW_LEAD, {
    name: company.name || "LAXMI ENTERPRISES",
    phone: company.phone || "+91 96236 99423",
  });

  return (
    <div className="modal-backdrop" onClick={submitting ? undefined : onClose}>
      <div
        className="modal"
        onClick={(e) => e.stopPropagation()}
        style={{ maxWidth: 760, width: "95%", maxHeight: "92vh", display: "flex", flexDirection: "column" }}
      >
        {/* Header */}
        <div className="modal-head" style={{ padding: "14px 22px", borderBottom: "1px solid var(--border)" }}>
          <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
            <div style={{ width: 36, height: 36, borderRadius: 8, background: "rgba(0, 91, 181, 0.12)", color: "var(--primary)", display: "flex", alignItems: "center", justifyContent: "center" }}>
              <Sparkles size={18} />
            </div>
            <div>
              <h3 style={{ margin: 0, fontSize: "1.05rem" }}>WhatsApp Offer Templates</h3>
              <p style={{ margin: 0, fontSize: "0.78rem", color: "var(--text-muted)" }}>
                Create a message template, submit to Meta for verification, and send to all leads once approved
              </p>
            </div>
          </div>
          <button className="icon-btn" onClick={onClose} disabled={submitting} aria-label="Close">
            <X size={18} />
          </button>
        </div>

        {/* Sub-tabs */}
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", padding: "10px 22px", borderBottom: "1px solid var(--border)", gap: 10, flexWrap: "wrap" }}>
          <div style={{ display: "flex", gap: 8 }}>
            <button
              type="button"
              className={tab === "list" ? "primary" : "outline"}
              onClick={() => setTab("list")}
              style={{ fontSize: "0.82rem", padding: "6px 12px" }}
            >
              My Templates ({templates.length})
            </button>
            <button
              type="button"
              className={tab === "create" ? "primary" : "outline"}
              onClick={() => setTab("create")}
              style={{ fontSize: "0.82rem", padding: "6px 12px", display: "flex", alignItems: "center", gap: 5 }}
            >
              <Plus size={14} /> New Offer Template
            </button>
          </div>
          {tab === "list" && (
            <button
              type="button"
              className="outline"
              onClick={handleRefresh}
              disabled={refreshing}
              style={{ fontSize: "0.8rem", padding: "6px 12px", display: "flex", alignItems: "center", gap: 5 }}
            >
              <RefreshCw size={13} className={refreshing ? "spin" : ""} />
              {refreshing ? "Checking Meta..." : "Check Approval Status"}
            </button>
          )}
        </div>

        {/* Body */}
        <div className="modal-body" style={{ flex: 1, overflowY: "auto", padding: "18px 22px" }}>
          {!wabaConfigured && (
            <div style={{ background: "rgba(245, 158, 11, 0.1)", border: "1px solid rgba(245, 158, 11, 0.35)", borderRadius: 10, padding: 12, marginBottom: 14, fontSize: "0.83rem" }}>
              Backend needs <code>WHATSAPP_WABA_ID</code>, <code>WHATSAPP_ACCESS_TOKEN</code>, and <code>WHATSAPP_PHONE_NUMBER_ID</code> in <code>.env</code> to sync &amp; submit templates to Meta.
            </div>
          )}

          {tab === "list" && (
            <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
              {templates.length === 0 ? (
                <div style={{ textAlign: "center", padding: "32px 16px", border: "1px dashed var(--border)", borderRadius: 12 }}>
                  <p style={{ margin: "0 0 12px", color: "var(--text-muted)", fontSize: "0.9rem" }}>
                    No WhatsApp templates on this account yet. Create your first offer template in 30 seconds!
                  </p>
                  <button type="button" className="primary" onClick={() => setTab("create")} style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
                    <Plus size={15} /> Create First Template
                  </button>
                </div>
              ) : (
                templates.map((tpl) => {
                  const badge = statusBadge(tpl.status);
                  const BadgeIcon = badge.Icon;
                  const isApproved = String(tpl.status).toUpperCase() === "APPROVED";
                  return (
                    <div key={tpl.id || tpl.name} style={{ border: "1px solid var(--border)", borderRadius: 12, padding: 14, background: "var(--surface)" }}>
                      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 10, flexWrap: "wrap", marginBottom: 8 }}>
                        <div>
                          <div style={{ fontWeight: 700, fontSize: "0.95rem", color: "var(--text-main)" }}>
                            {tpl.label || tpl.name}
                          </div>
                          <div style={{ fontSize: "0.75rem", color: "var(--text-muted)", marginTop: 2 }}>
                            Code: <code>{tpl.name}</code> • {tpl.category || "MARKETING"} • Language: {tpl.language || "en"}
                            {tpl.imageHeader ? " • Image Header" : ""}
                          </div>
                        </div>
                        <span style={{ display: "inline-flex", alignItems: "center", gap: 5, fontSize: "0.75rem", fontWeight: 700, padding: "4px 10px", borderRadius: 20, background: badge.bg, color: badge.color }}>
                          <BadgeIcon size={13} /> {badge.label}
                        </span>
                      </div>

                      {tpl.preview && (
                        <pre style={{ margin: "8px 0", padding: "10px 12px", background: "var(--table-hover)", borderRadius: 8, whiteSpace: "pre-wrap", fontFamily: "inherit", fontSize: "0.8rem", lineHeight: 1.45, color: "var(--text-main)" }}>
                          {tpl.preview}
                        </pre>
                      )}

                      {tpl.status === "REJECTED" && tpl.rejectedReason && (
                        <div style={{ fontSize: "0.78rem", color: "#dc2626", marginBottom: 8 }}>
                          <strong>Meta reason:</strong> {tpl.rejectedReason}
                        </div>
                      )}

                      <div style={{ display: "flex", justifyContent: "flex-end", gap: 8, marginTop: 8 }}>
                        {wabaConfigured && (
                          <button
                            type="button"
                            className="outline"
                            onClick={() => handleDelete(tpl)}
                            disabled={deletingName === tpl.name}
                            style={{ fontSize: "0.78rem", padding: "5px 10px", color: "var(--danger)", display: "flex", alignItems: "center", gap: 4 }}
                          >
                            <Trash2 size={13} /> {deletingName === tpl.name ? "Deleting..." : "Delete"}
                          </button>
                        )}
                        {isApproved && (
                          <button
                            type="button"
                            className="primary"
                            onClick={() => onUseTemplate?.(tpl)}
                            style={{ background: "#25D366", borderColor: "#25D366", color: "#fff", fontSize: "0.8rem", padding: "6px 12px", fontWeight: 700, display: "flex", alignItems: "center", gap: 5 }}
                          >
                            <Send size={13} /> Use &amp; Send to Leads
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          )}

          {tab === "create" && (
            <form id="create-wa-template-form" onSubmit={handleCreate}>
              {errorMsg && (
                <div style={{ background: "rgba(239, 68, 68, 0.1)", border: "1px solid rgba(239, 68, 68, 0.35)", color: "#dc2626", borderRadius: 8, padding: "10px 12px", marginBottom: 12, fontSize: "0.83rem" }}>
                  {errorMsg}
                </div>
              )}

              <div className="form-grid" style={{ marginBottom: 12 }}>
                <div className="form-group">
                  <label>Template Title *</label>
                  <input
                    className="form-input"
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    placeholder="e.g. Winter Silage Offer"
                    required
                  />
                </div>
                <div className="form-group">
                  <label>Message Type</label>
                  <select className="form-select" value={category} onChange={(e) => setCategory(e.target.value)}>
                    <option value="MARKETING">Offer / Promotion (Marketing)</option>
                    <option value="UTILITY">Order / Inquiry Follow-up (Utility)</option>
                  </select>
                </div>
                <div className="form-group">
                  <label>Language</label>
                  <select className="form-select" value={language} onChange={(e) => setLanguage(e.target.value)}>
                    <option value="en">English (en)</option>
                    <option value="hi">Hindi (hi)</option>
                    <option value="mr">Marathi (mr)</option>
                  </select>
                </div>
                <div className="form-group">
                  <label>Footer Note (Optional)</label>
                  <input
                    className="form-input"
                    value={footerText}
                    onChange={(e) => setFooterText(e.target.value)}
                    maxLength={60}
                    placeholder="Reply STOP to opt out"
                  />
                </div>
              </div>

              <div className="form-group" style={{ marginBottom: 12 }}>
                <label>Message Body *</label>
                <div style={{ display: "flex", flexWrap: "wrap", gap: 6, marginBottom: 8 }}>
                  {FRIENDLY_VARS.map((v) => (
                    <button
                      key={v.token}
                      type="button"
                      onClick={() => insertVar(v.token)}
                      style={{ fontSize: "0.74rem", padding: "4px 10px", borderRadius: 20, border: "1px solid var(--border)", background: "var(--surface)", color: "var(--primary)", cursor: "pointer", fontWeight: 600 }}
                    >
                      {v.label}
                    </button>
                  ))}
                </div>
                <textarea
                  ref={textareaRef}
                  className="form-input"
                  rows={5}
                  value={bodyText}
                  onChange={(e) => setBodyText(e.target.value)}
                  style={{ lineHeight: 1.55, fontSize: "0.85rem" }}
                  placeholder="Write your offer message..."
                  required
                />
                <span className="form-help">
                  Tip: Start and end with normal words (do not put a variable chip at the very start or very end).
                </span>
              </div>

              {canCreateImageTemplate && (
                <div style={{ border: "1px dashed var(--border)", borderRadius: 10, padding: 12, marginBottom: 14, display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
                  <ImageIcon size={16} style={{ color: "var(--primary)" }} />
                  <span style={{ fontSize: "0.84rem" }}>Sample Poster Image (optional — only if sending poster offers):</span>
                  <input
                    ref={fileRef}
                    type="file"
                    accept="image/jpeg,image/png"
                    style={{ display: "none" }}
                    onChange={(e) => setImageFile(e.target.files?.[0] || null)}
                  />
                  <button type="button" className="outline" onClick={() => fileRef.current?.click()} style={{ fontSize: "0.8rem", padding: "4px 10px" }}>
                    {imageFile ? imageFile.name : "Choose JPG/PNG"}
                  </button>
                  {imageFile && (
                    <button type="button" onClick={() => setImageFile(null)} style={{ border: "none", background: "none", color: "var(--danger)", cursor: "pointer", fontSize: "0.78rem" }}>
                      Remove
                    </button>
                  )}
                </div>
              )}

              {/* Live Preview */}
              <div style={{ background: "rgba(37, 211, 102, 0.06)", border: "1px solid rgba(37, 211, 102, 0.3)", borderRadius: 10, padding: 12 }}>
                <div style={{ fontSize: "0.82rem", fontWeight: 700, color: "#128C7E", marginBottom: 6 }}>
                  📱 Sample Preview (Ramesh Patil — Zalta)
                </div>
                <pre style={{ margin: 0, whiteSpace: "pre-wrap", fontFamily: "inherit", fontSize: "0.82rem", lineHeight: 1.5, color: "var(--text-main)" }}>
                  {previewRendered}
                </pre>
                {footerText && (
                  <div style={{ marginTop: 6, fontSize: "0.74rem", color: "var(--text-muted)" }}>{footerText}</div>
                )}
              </div>
            </form>
          )}
        </div>

        {/* Footer */}
        <div className="modal-footer" style={{ padding: "12px 22px", borderTop: "1px solid var(--border)", display: "flex", justifyContent: "space-between", alignItems: "center" }}>
          <button type="button" className="outline" onClick={onClose} disabled={submitting}>
            Close
          </button>
          {tab === "create" && (
            <button
              type="submit"
              form="create-wa-template-form"
              className="primary"
              disabled={submitting || !wabaConfigured}
              style={{ fontWeight: 700, display: "flex", alignItems: "center", gap: 6 }}
            >
              <Send size={14} /> {submitting ? "Submitting to Meta..." : "Submit to Meta for Verification"}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
