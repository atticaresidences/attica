// ============================================================
//  Edge Function : submit-application-baux
//  Sous-site des baux location.atticaresidences.ch (studios à l'année,
//  suites au mois, parkings). Projet Supabase « AR Check-in hotel (Zurich) »,
//  eu-central-2 (Suisse), depuis le 22.12.2026 (avant : submit-application,
//  projet Irlande lmcvmvmhyvoizdgnqhfm).
//  Reçoit un formulaire (champs + documents), stocke les fichiers dans le
//  bucket privé "baux-applications", enregistre la demande dans
//  public.baux_applications, puis envoie l'alerte e-mail par Infomaniak
//  (Suisse, SMTP 465, même expéditeur que submit-checkin) si
//  INFOMANIAK_SMTP_PASSWORD est défini.
//  Destinataires : BAUX_NOTIFY_EMAIL (facultatif, séparés par des virgules),
//  sinon info@atticaresidences.ch et info@segurimmo.ch.
//  TOTALEMENT SÉPARÉ du check-in hôtel (hotel_checkins) et de l'app (app_*).
// ============================================================
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const DEFAULT_NOTIFY = "info@atticaresidences.ch,info@segurimmo.ch";

// ---- Envoi SMTP minimal (Infomaniak, Suisse, port 465 TLS) – identique à submit-checkin ----
function b64(u8: Uint8Array): string { let s = ""; for (const b of u8) s += String.fromCharCode(b); return btoa(s); }
function encWord(text: string): string {
  // RFC 2047 : morceaux base64 de 45 octets max, sans couper un caractère UTF-8.
  const enc = new TextEncoder(); const parts: string[] = []; let cur = "";
  for (const ch of text) {
    if (enc.encode(cur + ch).length > 45) { parts.push(cur); cur = ch; } else cur += ch;
  }
  if (cur) parts.push(cur);
  return parts.map((p) => `=?UTF-8?B?${b64(enc.encode(p))}?=`).join("\r\n ");
}
async function smtpSend(user: string, pass: string, fromName: string, to: string[], subject: string, html: string) {
  const conn = await Deno.connectTls({ hostname: "mail.infomaniak.com", port: 465 });
  const enc = new TextEncoder(); const dec = new TextDecoder();
  let buf = "";
  async function writeAll(u8: Uint8Array) { let o = 0; while (o < u8.length) o += await conn.write(u8.subarray(o)); }
  async function read(): Promise<string> {
    while (true) {
      const lines = buf.split("\r\n");
      for (let i = 0; i < lines.length - 1; i++) {
        if (/^\d{3} /.test(lines[i])) { const out = lines.slice(0, i + 1).join("\n"); buf = lines.slice(i + 1).join("\r\n"); return out; }
      }
      const chunk = new Uint8Array(4096); const n = await conn.read(chunk);
      if (n === null) throw new Error("SMTP: connexion fermée");
      buf += dec.decode(chunk.subarray(0, n));
    }
  }
  async function cmd(line: string, expect: string) {
    await writeAll(enc.encode(line + "\r\n"));
    const r = await read(); if (!r.split("\n").pop()!.startsWith(expect)) throw new Error("SMTP " + line.split(" ")[0] + ": " + r);
  }
  try {
    const hello = await read(); if (!hello.startsWith("220")) throw new Error("SMTP accueil: " + hello);
    await cmd("EHLO atticaresidences.ch", "250");
    await cmd("AUTH LOGIN", "334");
    await cmd(btoa(user), "334");
    await cmd(b64(enc.encode(pass)), "235");
    await cmd(`MAIL FROM:<${user}>`, "250");
    for (const t of to) await cmd(`RCPT TO:<${t}>`, "250");
    await cmd("DATA", "354");
    const body = b64(enc.encode(html)).replace(/.{1,76}/g, "$&\r\n");
    const msg = [
      `From: ${encWord(fromName)} <${user}>`,
      `To: ${to.map((t) => `<${t}>`).join(", ")}`,
      `Subject: ${encWord(subject)}`,
      `Date: ${new Date().toUTCString()}`,
      `Message-ID: <${crypto.randomUUID()}@atticaresidences.ch>`,
      "MIME-Version: 1.0",
      "Content-Type: text/html; charset=utf-8",
      "Content-Transfer-Encoding: base64",
      "",
      body,
    ].join("\r\n");
    await writeAll(enc.encode(msg + "\r\n.\r\n"));
    const r = await read(); if (!r.startsWith("250")) throw new Error("SMTP DATA: " + r);
    try { await cmd("QUIT", "221"); } catch (_) { /* rien */ }
  } finally { try { conn.close(); } catch (_) { /* déjà fermé */ } }
}

// Noms de champs de fichiers attendus (tout autre nom -> dossier "misc").
const ALLOWED_FIELDS = new Set([
  "piece_identite", "justificatifs_financiers", "justificatifs", "extrait_poursuites", "assurance_copie",
]);
// Signatures binaires (magic bytes) des types réellement acceptés.
const MAGIC: Array<{ type: string; bytes: number[] }> = [
  { type: "application/pdf", bytes: [0x25, 0x50, 0x44, 0x46] }, // %PDF
  { type: "image/jpeg", bytes: [0xff, 0xd8, 0xff] },           // JPEG
  { type: "image/png", bytes: [0x89, 0x50, 0x4e, 0x47] },      // PNG
];
const MAX_FILE_BYTES = 10 * 1024 * 1024; // 10 Mo par fichier
const MAX_FILES = 25;

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...cors, "Content-Type": "application/json" },
  });
}

function safeName(name: string) {
  return name.replace(/[^\w.\-]+/g, "_").slice(-120) || "fichier";
}

function escapeHtml(s: unknown): string {
  return String(s ?? "").replace(/[&<>"']/g, (c) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  }[c]!));
}

async function sniffType(file: File): Promise<string | null> {
  const head = new Uint8Array(await file.slice(0, 8).arrayBuffer());
  for (const m of MAGIC) {
    if (m.bytes.every((b, i) => head[i] === b)) return m.type;
  }
  return null;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);

  try {
    const form = await req.formData();

    // Anti-spam : si le pot de miel est rempli, on simule un succès.
    if (String(form.get("_gotcha") ?? "").length > 0) return json({ ok: true });

    const type = String(form.get("form_type") ?? "");
    if (type !== "annuelle" && type !== "mensuelle" && type !== "parking") {
      return json({ error: "Type de formulaire invalide" }, 400);
    }

    const fields: Record<string, string> = {};
    const fileEntries: Array<{ field: string; file: File }> = [];

    for (const [key, value] of form.entries()) {
      if (key === "_gotcha" || key === "form_type") continue;
      if (value instanceof File) {
        if (value.size === 0) continue;
        fileEntries.push({ field: key, file: value });
      } else {
        fields[key] = fields[key] ? `${fields[key]}, ${value}` : String(value);
      }
    }

    if (!fields["email"]) return json({ error: "Email requis" }, 400);
    if (fileEntries.length > MAX_FILES) return json({ error: "Trop de fichiers" }, 400);

    const prepared: Array<{ field: string; file: File; contentType: string }> = [];
    for (const { field, file } of fileEntries) {
      if (file.size > MAX_FILE_BYTES) return json({ error: `Fichier trop volumineux : ${file.name}` }, 400);
      const sniffed = await sniffType(file);
      if (!sniffed) return json({ error: `Type de fichier non autorisé : ${file.name}` }, 400);
      const safeField = ALLOWED_FIELDS.has(field) ? field : "misc";
      prepared.push({ field: safeField, file, contentType: sniffed });
    }

    const supabase = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
    );

    const id = crypto.randomUUID();
    const stored: Array<Record<string, unknown>> = [];

    for (const { field, file, contentType } of prepared) {
      const path = `${type}/${id}/${field}/${safeName(file.name)}`;
      const { error: upErr } = await supabase.storage
        .from("baux-applications")
        .upload(path, file, { contentType, upsert: false });
      if (upErr) throw upErr;
      stored.push({ field, path, name: file.name, size: file.size, type: contentType });
    }

    const applicantName = [fields["prenom"], fields["nom"]].filter(Boolean).join(" ").trim();

    const { error: insErr } = await supabase.from("baux_applications").insert({
      id,
      type,
      status: "new",
      applicant_name: applicantName || null,
      applicant_email: fields["email"] || null,
      applicant_phone: fields["tel_portable"] || fields["telephone"] || null,
      data: fields,
      files: stored,
    });
    if (insErr) throw insErr;

    // Alerte e-mail (Infomaniak, Suisse) – sans pièce jointe : les documents
    // restent dans le stockage sécurisé (tableau de bord admin.html).
    const smtpPass = Deno.env.get("INFOMANIAK_SMTP_PASSWORD");
    const smtpUser = Deno.env.get("INFOMANIAK_SMTP_USER") || "info@atticaresidences.ch";
    const fromName = "Attica Résidences – Location";
    const to = (Deno.env.get("BAUX_NOTIFY_EMAIL") || DEFAULT_NOTIFY).split(",").map((x) => x.trim()).filter(Boolean);
    if (smtpPass) {
      const safeWho = applicantName || fields["email"] || "";
      const rows = Object.entries(fields)
        .map(([k, v]) =>
          `<tr><td style="padding:3px 12px;color:#888;white-space:nowrap">${escapeHtml(k)}</td><td style="padding:3px 12px">${escapeHtml(v)}</td></tr>`
        )
        .join("");
      const html = `<div style="font-family:Arial,sans-serif;font-size:14px"><h2 style="font-family:Georgia,serif;color:#A8843A;font-weight:400">Nouvelle demande de location — ${escapeHtml(type)}</h2>
        <p><strong>${escapeHtml(safeWho)}</strong> — ${stored.length} document(s) joint(s).</p>
        <p><a href="https://location.atticaresidences.ch/admin.html">Ouvrir le tableau de bord</a> pour consulter le dossier et télécharger les pièces.</p>
        <table style="border-collapse:collapse;font-family:Arial,sans-serif;font-size:13px">${rows}</table></div>`;
      const subject = `Nouvelle demande ${type} — ${safeWho}`.replace(/[\r\n]+/g, " ").slice(0, 200);
      try {
        await smtpSend(smtpUser, smtpPass, fromName, to, subject, html);
      } catch (e) { console.error("alerte e-mail non envoyee", e); /* l'échec de l'e-mail ne bloque jamais l'enregistrement */ }
    }

    return json({ ok: true, id });
  } catch (err) {
    console.error(err);
    return json({ error: "Erreur serveur" }, 500);
  }
});
