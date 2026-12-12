const crypto = require("node:crypto");
const http = require("node:http");
const {
  getDonationSettings,
  parseAmount,
  publishDonationAnnouncement,
  resolveWebhookDonorMember
} = require("./donationSystem");

const MAX_BODY_BYTES = 64 * 1024;

function sendJson(res, statusCode, payload) {
  res.writeHead(statusCode, { "Content-Type": "application/json; charset=utf-8" });
  res.end(JSON.stringify(payload));
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    let total = 0;
    const chunks = [];

    req.on("data", (chunk) => {
      total += chunk.length;
      if (total > MAX_BODY_BYTES) {
        reject(new Error("Payload too large"));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });

    req.on("end", () => {
      const raw = Buffer.concat(chunks).toString("utf8").trim();
      if (!raw) {
        resolve({});
        return;
      }
      try {
        resolve(JSON.parse(raw));
      } catch {
        reject(new Error("Invalid JSON body"));
      }
    });

    req.on("error", (err) => reject(err));
  });
}

function safeTokenEquals(a, b) {
  const bufA = Buffer.from(String(a || ""), "utf8");
  const bufB = Buffer.from(String(b || ""), "utf8");
  if (!bufA.length || bufA.length !== bufB.length) {
    return false;
  }
  return crypto.timingSafeEqual(bufA, bufB);
}

/**
 * Normalize payloads from Saweria, Trakteer, BagiBagi, Sociabuzz, or Generic JSON.
 */
function normalizeWebhookPayload(platformHint, body = {}) {
  const data = body && typeof body.data === "object" && body.data !== null ? body.data : body;
  const hint = String(platformHint || "donation").toLowerCase();

  // 1. Saweria
  if (hint === "saweria" || "donator_name" in data || "amount_raw" in data) {
    return {
      source: "saweria",
      donorName: String(data.donator_name || data.name || "Donatur Saweria").trim(),
      amount: parseAmount(data.amount_raw ?? data.amount ?? data.cut),
      note: String(data.message || "").trim(),
      txId: String(data.id || ""),
      explicitUserId: String(data.discord_id || data.userId || ""),
      date: data.created_at ? new Date(data.created_at) : new Date()
    };
  }

  // 2. Trakteer
  if (hint === "trakteer" || "supporter_name" in data || "supporter_message" in data) {
    const unitInfo = data.quantity && data.unit ? ` (${data.quantity} ${data.unit})` : "";
    const rawMsg = String(data.supporter_message || data.message || "").trim();
    return {
      source: "trakteer",
      donorName: String(data.supporter_name || data.name || "Supporter Trakteer").trim(),
      amount: parseAmount(data.price ?? data.amount ?? data.net_amount),
      note: rawMsg || (unitInfo ? `Mentraktir${unitInfo}` : ""),
      txId: String(data.transaction_id || data.id || ""),
      explicitUserId: String(data.discord_id || data.userId || ""),
      date: data.created_at ? new Date(data.created_at) : new Date()
    };
  }

  // 3. Sociabuzz
  if (hint === "sociabuzz" || "supporter" in data || "amount_settled" in data) {
    return {
      source: "sociabuzz",
      donorName: String(data.supporter || data.name || "Supporter Sociabuzz").trim(),
      amount: parseAmount(data.amount_settled ?? data.amount),
      note: String(data.message || "").trim(),
      txId: String(data.id || data.transaction_id || ""),
      explicitUserId: String(data.discord_id || data.userId || ""),
      date: data.created_at ? new Date(data.created_at) : new Date()
    };
  }

  // 4. BagiBagi
  if (hint === "bagibagi") {
    return {
      source: "bagibagi",
      donorName: String(data.name || data.sender || "Donatur BagiBagi").trim(),
      amount: parseAmount(data.amount ?? data.nominal),
      note: String(data.message || data.note || "").trim(),
      txId: String(data.transaction_id || data.id || ""),
      explicitUserId: String(data.discord_id || data.userId || ""),
      date: data.created_at ? new Date(data.created_at) : new Date()
    };
  }

  // 5. Generic JSON
  return {
    source: String(data.source || "webhook").toLowerCase(),
    donorName: String(data.donorName || data.donor_name || data.name || data.sender || "Donatur Murphy").trim(),
    amount: parseAmount(data.amount ?? data.nominal ?? data.price),
    note: String(data.note || data.message || "").trim(),
    txId: String(data.txId || data.transaction_id || data.id || ""),
    explicitUserId: String(data.userId || data.discord_id || ""),
    date: data.created_at ? new Date(data.created_at) : new Date()
  };
}

function startDonationWebhookServer(client) {
  const cfg = client?.config?.donationWebhook || {};
  if (cfg.enabled === false) {
    return null;
  }

  const host = cfg.host || "0.0.0.0";
  const port = Number.parseInt(String(cfg.port || 3219), 10) || 3219;

  const server = http.createServer(async (req, res) => {
    try {
      const parsedUrl = new URL(req.url || "/", `http://${req.headers.host || "localhost"}`);
      const pathname = parsedUrl.pathname.replace(/\/+$/, "") || "/";

      if (req.method === "GET" && pathname === "/health") {
        sendJson(res, 200, { ok: true, service: "murphy-donation-webhook" });
        return;
      }

      if (req.method !== "POST") {
        sendJson(res, 405, { ok: false, error: "Method not allowed" });
        return;
      }

      // Match /webhook/<platform>/<guildId>[/<secret>]
      const match = pathname.match(/^\/webhook\/(donation|saweria|trakteer|bagibagi|sociabuzz)\/(\d{17,20})(?:\/([^/]+))?$/i);
      if (!match) {
        sendJson(res, 404, { ok: false, error: "Not found" });
        return;
      }

      const [, platformHint, guildId, pathSecret] = match;
      const providedSecret = pathSecret
        || parsedUrl.searchParams.get("token")
        || req.headers["x-webhook-token"]
        || req.headers["x-donation-token"]
        || "";

      const settings = getDonationSettings(guildId);
      if (!settings.webhookSecret || !safeTokenEquals(providedSecret, settings.webhookSecret)) {
        sendJson(res, 401, { ok: false, error: "Invalid webhook token" });
        return;
      }

      if (!client.isReady()) {
        sendJson(res, 503, { ok: false, error: "Bot is not ready yet" });
        return;
      }

      const guild = client.guilds.cache.get(guildId)
        || await client.guilds.fetch(guildId).catch(() => null);
      if (!guild) {
        sendJson(res, 404, { ok: false, error: "Guild not found" });
        return;
      }

      const body = await readJsonBody(req);
      const normalized = normalizeWebhookPayload(platformHint, body);

      if (!Number.isInteger(normalized.amount) || normalized.amount <= 0) {
        sendJson(res, 400, { ok: false, error: "Amount must be greater than 0" });
        return;
      }

      const donorMember = await resolveWebhookDonorMember(
        guild,
        normalized.donorName,
        normalized.note,
        normalized.explicitUserId
      );

      const result = await publishDonationAnnouncement(guild, client, {
        donorMember,
        donorName: normalized.donorName,
        amount: normalized.amount,
        note: normalized.note,
        source: normalized.source,
        date: normalized.date,
        txId: normalized.txId
      });

      if (!result.ok) {
        sendJson(res, 422, { ok: false, error: result.reason });
        return;
      }

      sendJson(res, 200, {
        ok: true,
        duplicate: Boolean(result.duplicate),
        linkedMemberId: result.donorMember?.id || null,
        rank: result.rankInfo?.rank || null
      });
    } catch (error) {
      console.error("[Donation Webhook] Request error:", error.message);
      sendJson(res, 400, { ok: false, error: error.message || "Bad request" });
    }
  });

  server.on("error", (error) => {
    console.error(`[Donation Webhook] Failed to start on ${host}:${port}:`, error.message);
  });

  server.listen(port, host, () => {
    console.log(`[Donation Webhook] Listening on http://${host}:${port}/webhook/<platform>/<guildId>/<secret>`);
  });

  client.donationWebhookServer = server;
  return server;
}

module.exports = {
  normalizeWebhookPayload,
  startDonationWebhookServer
};
