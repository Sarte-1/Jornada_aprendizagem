"use strict";

const http = require("node:http");
const path = require("node:path");
const { readFile } = require("node:fs/promises");

const host = "127.0.0.1";
const port = Number(process.env.PORT) || 4173;
const botToken = process.env.TELEGRAM_BOT_TOKEN || "";
const telegramUsername = (process.env.TELEGRAM_USERNAME || "Sarte_01").replace(/^@/, "");
let resolvedChatId = process.env.TELEGRAM_CHAT_ID || "";
const maxRequestBytes = 8192;
const staticFiles = new Map([
  ["/", ["index.html", "text/html; charset=utf-8"]],
  ["/index.html", ["index.html", "text/html; charset=utf-8"]],
  ["/app.js", ["app.js", "text/javascript; charset=utf-8"]],
  ["/styles.css", ["styles.css", "text/css; charset=utf-8"]],
]);

function sendJson(response, status, value) {
  response.writeHead(status, {
    "content-type": "application/json; charset=utf-8",
    "cache-control": "no-store",
    "x-content-type-options": "nosniff",
  });
  response.end(JSON.stringify(value));
}

function readJson(request) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    request.on("data", (chunk) => {
      size += chunk.length;
      if (size > maxRequestBytes) {
        const error = new Error("A requisição excede o limite permitido.");
        error.statusCode = 413;
        reject(error);
        request.resume();
        return;
      }
      chunks.push(chunk);
    });
    request.on("end", () => {
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString("utf8")));
      } catch {
        const error = new Error("O corpo da requisição não contém JSON válido.");
        error.statusCode = 400;
        reject(error);
      }
    });
    request.on("error", reject);
  });
}

function validateCycle(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return "Os dados do ciclo são inválidos.";
  const requiredText = { operator: 100, post: 24, operation: 120, date: 20, time: 20 };
  for (const [field, maxLength] of Object.entries(requiredText)) {
    if (typeof value[field] !== "string" || value[field].trim().length === 0) {
      return `O campo ${field} é obrigatório.`;
    }
    if (value[field].length > maxLength) return `O campo ${field} excede o tamanho permitido.`;
  }
  if (typeof value.lot === "string" && value.lot.length > 100) return "O lote excede o tamanho permitido.";
  if (typeof value.shift === "string" && value.shift.length > 40) return "O turno excede o tamanho permitido.";
  if (!Number.isFinite(value.seconds) || value.seconds <= 0) return "O tempo do ciclo é inválido.";
  if (!Number.isFinite(value.tcy) || value.tcy <= 0) return "O Tcy do ciclo é inválido.";
  return null;
}

function formatSeconds(value) {
  return `${Number(value).toFixed(1).replace(".", ",")} s`;
}

function telegramMessage(cycle) {
  const deviation = cycle.seconds - cycle.tcy;
  const lines = [
    "🚨 ALERTA: ciclo acima do Tcy",
    `Posto: ${cycle.post}`,
    `Operador: ${cycle.operator}`,
    `Operação: ${cycle.operation}`,
  ];
  if (cycle.lot) lines.push(`Peça/lote: ${cycle.lot}`);
  if (cycle.shift) lines.push(`Turno: ${cycle.shift}`);
  lines.push(
    `Data: ${cycle.date}`,
    `Início: ${cycle.startedTime || "—"} · Fim: ${cycle.time}`,
    `Tempo: ${formatSeconds(cycle.seconds)}`,
    `Tcy: ${formatSeconds(cycle.tcy)}`,
    `Desvio: +${formatSeconds(deviation)}`,
  );
  return lines.join("\n");
}

async function sendTelegramAlert(cycle) {
  const response = await fetch(`https://api.telegram.org/bot${botToken}/sendMessage`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ chat_id: resolvedChatId, text: telegramMessage(cycle) }),
    signal: AbortSignal.timeout(10000),
  });
  const result = await response.json();
  if (!response.ok || !result.ok) {
    throw new Error(result.description || "A API do Telegram recusou o alerta.");
  }
}

async function connectTelegramRecipient() {
  if (!botToken) throw new Error("Configure TELEGRAM_BOT_TOKEN no ambiente do servidor.");
  if (!telegramUsername) throw new Error("Configure TELEGRAM_USERNAME no ambiente do servidor.");
  const response = await fetch(`https://api.telegram.org/bot${botToken}/getUpdates?limit=100`, {
    signal: AbortSignal.timeout(10000),
  });
  const result = await response.json();
  if (!response.ok || !result.ok) {
    throw new Error(result.description || "Não foi possível consultar as mensagens do bot.");
  }
  const updates = Array.isArray(result.result) ? result.result : [];
  const update = updates.slice().reverse().find((item) => {
    const message = item.message;
    const username = message?.from?.username || message?.chat?.username || "";
    return message?.chat?.type === "private" && username.toLowerCase() === telegramUsername.toLowerCase();
  });
  if (!update) {
    throw new Error(`Abra o bot no Telegram e envie /start pela conta @${telegramUsername}; depois tente conectar novamente.`);
  }
  resolvedChatId = String(update.message.chat.id);
}

async function handleRequest(request, response) {
  const requestUrl = new URL(request.url, `http://${host}:${port}`);

  if (requestUrl.pathname === "/api/health" && request.method === "GET") {
    sendJson(response, 200, {
      telegramConfigured: Boolean(botToken),
      telegramConnected: Boolean(botToken && resolvedChatId),
      recipient: telegramUsername ? `@${telegramUsername}` : "",
    });
    return;
  }

  if (requestUrl.pathname === "/api/telegram/connect") {
    if (request.method !== "POST") {
      sendJson(response, 405, { error: "Método não permitido." });
      return;
    }
    try {
      if (!resolvedChatId) await connectTelegramRecipient();
      sendJson(response, 200, { connected: true, recipient: `@${telegramUsername}` });
    } catch (error) {
      sendJson(response, 502, { error: error.message });
    }
    return;
  }

  if (requestUrl.pathname === "/api/telegram/alert") {
    if (request.method !== "POST") {
      sendJson(response, 405, { error: "Método não permitido." });
      return;
    }
    if (!botToken || !resolvedChatId) {
      sendJson(response, 503, { error: "Conecte o bot ao destinatário antes de enviar alertas." });
      return;
    }
    let payload;
    try {
      payload = await readJson(request);
    } catch (error) {
      sendJson(response, error.statusCode || 400, { error: error.message });
      return;
    }
    const validationError = validateCycle(payload);
    if (validationError) {
      sendJson(response, 400, { error: validationError });
      return;
    }
    if (payload.seconds <= payload.tcy) {
      sendJson(response, 422, { error: "O ciclo não ultrapassou o Tcy; nenhum alerta foi enviado." });
      return;
    }
    try {
      await sendTelegramAlert(payload);
      sendJson(response, 200, { sent: true });
    } catch (error) {
      sendJson(response, 502, { error: `Falha no envio ao Telegram: ${error.message}` });
    }
    return;
  }

  if (request.method !== "GET" || !staticFiles.has(requestUrl.pathname)) {
    sendJson(response, 404, { error: "Rota não encontrada." });
    return;
  }
  const [fileName, contentType] = staticFiles.get(requestUrl.pathname);
  try {
    const content = await readFile(path.join(__dirname, fileName));
    response.writeHead(200, {
      "content-type": contentType,
      "cache-control": "no-store",
      "x-content-type-options": "nosniff",
    });
    response.end(content);
  } catch (error) {
    console.error("Falha ao servir arquivo estático.", error);
    sendJson(response, 500, { error: "Não foi possível carregar o site." });
  }
}

http.createServer((request, response) => {
  handleRequest(request, response).catch((error) => {
    console.error("Falha ao processar requisição local.", error);
    if (!response.headersSent) sendJson(response, 500, { error: "Erro interno no servidor local." });
    else response.destroy();
  });
}).listen(port, host, () => {
  console.log(`Jornada Lean em http://${host}:${port}`);
  console.log(`Integração Telegram: ${botToken ? `bot configurado para @${telegramUsername}` : "aguardando token do bot"}`);
});
