const app = document.querySelector("#app");
const toast = document.querySelector("#toast");

const iconPaths = {
  dashboard: '<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/>',
  cycle: '<circle cx="12" cy="12" r="8.5"/><path d="M12 7v5l3 2"/><path d="M5 5l2 2"/>',
  history: '<path d="M4 5h16M4 10h16M4 15h10M4 20h10"/><circle cx="18" cy="18" r="3"/>',
  settings: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.9l.1.1-1.6 2.8-.2-.1a1.7 1.7 0 0 0-1.8.2l-.2.1h-3.2l-.1-.2a1.7 1.7 0 0 0-1.5-1.1 1.7 1.7 0 0 0-1.5 1.1l-.1.2H6.4l-.1-.2a1.7 1.7 0 0 0-1.8-.2l-.2.1-1.6-2.8.1-.1a1.7 1.7 0 0 0 .3-1.9l-.1-.2v-3.2l.2-.1a1.7 1.7 0 0 0 1.1-1.5 1.7 1.7 0 0 0-1.1-1.5l-.2-.1V5.6l.2-.1a1.7 1.7 0 0 0 .2-1.8l-.1-.2 2.8-1.6.1.1a1.7 1.7 0 0 0 1.9.3l.2-.1h3.2l.1.2a1.7 1.7 0 0 0 1.5 1.1 1.7 1.7 0 0 0 1.5-1.1l.1-.2h3.2l.1.2a1.7 1.7 0 0 0 1.8.2l.2-.1 1.6 2.8-.1.1a1.7 1.7 0 0 0-.3 1.9l.1.2v3.2l-.2.1a1.7 1.7 0 0 0-1.1 1.5 1.7 1.7 0 0 0 1.1 1.5l.2.1v3.2z" transform="translate(1 1) scale(.92)"/>',
  list: '<path d="M9 6h11M9 12h11M9 18h11"/><path d="M4 6h.01M4 12h.01M4 18h.01"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  arrow: '<path d="M5 12h14M13 6l6 6-6 6"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  alert: '<path d="M12 3 2.8 20h18.4L12 3Z"/><path d="M12 9v4m0 3h.01"/>',
  trend: '<path d="m3 17 6-6 4 4 8-9"/><path d="M15 6h6v6"/>',
  check: '<path d="m5 12 4 4L19 6"/>',
  play: '<path d="m8 5 12 7-12 7V5Z"/>',
  stop: '<rect x="6" y="6" width="12" height="12" rx="2"/>',
  filter: '<path d="M4 6h16M7 12h10m-7 6h4"/>',
  reset: '<path d="M4 11a8 8 0 1 1 2.3 5.7"/><path d="M4 4v7h7"/>',
  calendar: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M16 3v4M8 3v4M3 10h18"/>',
  back: '<path d="m15 18-6-6 6-6"/>',
};

function icon(name, size = 15) {
  return `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${iconPaths[name] || iconPaths.dashboard}</svg>`;
}

const today = new Date();
const todayISO = today.toISOString().slice(0, 10);
const initialSettings = {
  posts: {
    P1: { operation: "", tcy: "" },
    P3: { operation: "", tcy: "" },
  },
  responsible: "",
  shift: "",
};
let settings = structuredClone(initialSettings);
let records = [];
let alerts = [];
let activeCycle = null;
let database;
let telegramStatus = { available: false, configured: false, connected: false, recipient: "" };
let currentRoute = location.hash.replace("#/", "") || "painel";
let historyPage = 1;
let filteredRecords = null;
let toastTimeout;

function openDatabase() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open("jornada-lean", 1);
    request.onupgradeneeded = () => {
      const store = request.result;
      if (!store.objectStoreNames.contains("cycles")) store.createObjectStore("cycles", { keyPath: "id" });
      if (!store.objectStoreNames.contains("settings")) store.createObjectStore("settings", { keyPath: "id" });
      if (!store.objectStoreNames.contains("alerts")) store.createObjectStore("alerts", { keyPath: "id" });
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error("Falha ao abrir o banco local."));
    request.onblocked = () => reject(new Error("Feche outras abas do Jornada Lean para atualizar o banco local."));
  });
}

function databaseRequest(storeName, mode, operation) {
  return new Promise((resolve, reject) => {
    const transaction = database.transaction(storeName, mode);
    const request = operation(transaction.objectStore(storeName));
    let result;
    if (request) {
      request.onsuccess = () => { result = request.result; };
      request.onerror = () => reject(request.error || new Error("Falha ao acessar o banco local."));
    }
    transaction.oncomplete = () => resolve(result);
    transaction.onerror = () => reject(transaction.error || new Error("Falha na transação do banco local."));
    transaction.onabort = () => reject(transaction.error || new Error("A transação do banco local foi cancelada."));
  });
}

function saveCompletedCycle(record, alert) {
  return new Promise((resolve, reject) => {
    const stores = alert ? ["cycles", "alerts", "settings"] : ["cycles", "settings"];
    const transaction = database.transaction(stores, "readwrite");
    transaction.objectStore("cycles").add(record);
    if (alert) transaction.objectStore("alerts").add(alert);
    transaction.objectStore("settings").delete("active-cycle");
    transaction.oncomplete = resolve;
    transaction.onerror = () => reject(transaction.error || new Error("Falha ao salvar o ciclo e o alerta."));
    transaction.onabort = () => reject(transaction.error || new Error("O salvamento do ciclo foi cancelado."));
  });
}

async function persistSettings() {
  await databaseRequest("settings", "readwrite", (store) => store.put({ id: "main", value: settings }));
}

async function persistActiveCycle() {
  if (activeCycle) {
    await databaseRequest("settings", "readwrite", (store) => store.put({ id: "active-cycle", value: activeCycle }));
  } else {
    await databaseRequest("settings", "readwrite", (store) => store.delete("active-cycle"));
  }
}

async function initializeDatabase() {
  if (!("indexedDB" in window)) throw new Error("Este navegador não oferece suporte ao banco local IndexedDB.");
  database = await openDatabase();
  const [storedSettings, storedCycles, storedAlerts, storedActiveCycle] = await Promise.all([
    databaseRequest("settings", "readonly", (store) => store.get("main")),
    databaseRequest("cycles", "readonly", (store) => store.getAll()),
    databaseRequest("alerts", "readonly", (store) => store.getAll()),
    databaseRequest("settings", "readonly", (store) => store.get("active-cycle")),
  ]);
  settings = storedSettings?.value || structuredClone(initialSettings);
  records = (storedCycles || []).sort((a, b) => `${b.date} ${b.time}`.localeCompare(`${a.date} ${a.time}`));
  alerts = (storedAlerts || []).sort((a, b) => b.createdAt - a.createdAt);
  activeCycle = storedActiveCycle?.value || null;

  if (!storedSettings && records.length === 0) await migratePreviousLocalData();
}

async function migratePreviousLocalData() {
  const previousSettings = localStorage.getItem("jornada-settings");
  const previousRecords = localStorage.getItem("jornada-records");
  const previousActiveCycle = localStorage.getItem("jornada-active-cycle");
  if (!previousSettings && !previousRecords && !previousActiveCycle) {
    await persistSettings();
    return;
  }

  if (previousSettings) {
    settings = { ...structuredClone(initialSettings), ...JSON.parse(previousSettings) };
    await persistSettings();
  }
  if (previousRecords) {
    const migratedRecords = JSON.parse(previousRecords).filter((record) => !record.sample);
    for (const record of migratedRecords) {
      records.push(record);
      await databaseRequest("cycles", "readwrite", (store) => store.put(record));
      const delta = deviation(record);
      if (delta !== null && delta > 0) {
        const alert = {
          id: `alert-${record.id}`,
          recordId: record.id,
          date: record.date,
          time: record.time,
          post: record.post,
          operator: record.operator,
          lot: record.lot || "",
          seconds: record.seconds,
          tcy: record.tcy,
          createdAt: record.endedAt || Date.parse(`${record.date}T${record.time}`) || Date.now(),
          read: false,
        };
        alerts.push(alert);
        await databaseRequest("alerts", "readwrite", (store) => store.put(alert));
      }
    }
  }
  if (previousActiveCycle) {
    activeCycle = JSON.parse(previousActiveCycle);
    await persistActiveCycle();
  }
  localStorage.removeItem("jornada-settings");
  localStorage.removeItem("jornada-records");
  localStorage.removeItem("jornada-active-cycle");
  records.sort((a, b) => `${b.date} ${b.time}`.localeCompare(`${a.date} ${a.time}`));
  alerts.sort((a, b) => b.createdAt - a.createdAt);
}

function showToast(message) {
  toast.textContent = message;
  toast.classList.add("show");
  clearTimeout(toastTimeout);
  toastTimeout = setTimeout(() => toast.classList.remove("show"), 2800);
}

function formatSeconds(value) {
  return `${Number(value).toFixed(1).replace(".", ",")} s`;
}

function formatDate(value, options = { day: "2-digit", month: "short", year: "numeric" }) {
  if (!value) return "—";
  return new Date(`${value}T12:00:00`).toLocaleDateString("pt-BR", options).replace(".", "");
}

function deviation(record) {
  if (!Number.isFinite(Number(record.tcy)) || Number(record.tcy) <= 0) return null;
  return Number(record.seconds) - Number(record.tcy);
}

function statusMarkup(record) {
  const delta = deviation(record);
  if (delta === null) return '<span class="status status-neutral">Sem Tcy</span>';
  const offStandard = delta > 0;
  return `<span class="status ${offStandard ? "status-warning" : "status-ok"}">${offStandard ? "Desvio" : "Conforme"}</span>`;
}

function recordRow(record, extended = false) {
  const delta = deviation(record);
  const deltaLabel = delta === null ? "—" : `${delta > 0 ? "+" : ""}${delta.toFixed(1).replace(".", ",")} s`;
  if (extended) {
    return `<tr>
      <td>${formatDate(record.date)}</td><td>${escapeHtml(record.startedTime || "—")}</td><td>${escapeHtml(record.time)}</td>
      <td><strong>${escapeHtml(record.post)}</strong></td><td>${escapeHtml(record.operation)}</td>
      <td>${escapeHtml(record.operator)}</td><td>${escapeHtml(record.lot || "—")}</td><td>${escapeHtml(record.shift || "—")}</td>
      <td><strong>${formatSeconds(record.seconds)}</strong></td><td>${record.tcy ? formatSeconds(record.tcy) : "—"}</td>
      <td>${deltaLabel}</td><td>${statusMarkup(record)}</td><td>${escapeHtml(record.observation || "—")}</td>
    </tr>`;
  }
  return `<tr>
    <td>${escapeHtml(record.time)}</td><td><strong>${escapeHtml(record.post)}</strong></td><td>${escapeHtml(record.operation)}</td>
    <td><strong>${formatSeconds(record.seconds)}</strong></td><td>${record.tcy ? formatSeconds(record.tcy) : "—"}</td>
    <td>${statusMarkup(record)}</td><td>${escapeHtml(record.operator)}</td>
  </tr>`;
}

const navItems = [
  ["painel", "Painel", "dashboard"],
  ["registrar", "Registrar ciclo", "cycle"],
  ["historico", "Histórico", "history"],
  ["configuracoes", "Configurações", "settings"],
];

function routeTo(route) {
  currentRoute = route;
  location.hash = `/${route}`;
  render();
}

function sidebar() {
  return `<aside class="sidebar">
    <div class="brand"><div class="brand-mark">j</div><div><div class="brand-name">Jornada</div><div class="brand-sub">LEAN LAB</div></div></div>
    <div class="nav-caption">MONITORAMENTO</div>
    <nav class="nav-list" aria-label="Navegação principal">
      ${navItems.map(([route, label, name]) => `<a href="#/${route}" class="nav-link ${currentRoute === route ? "active" : ""}" data-route="${route}"><span class="nav-icon">${icon(name)}</span><span>${label}</span></a>`).join("")}
    </nav>
    <div class="sidebar-spacer"></div>
    <div class="area-card"><div class="area-label">ÁREA MONITORADA</div><div class="area-name">Estação de usinagem</div></div>
    <div class="sidebar-user"><div class="avatar">DB</div><div><div class="user-name">Banco de dados local</div><div class="user-role">Armazenado neste navegador</div></div></div>
  </aside>`;
}

function shell(content, crumb) {
  return `<div class="app-shell">${sidebar()}<section class="main-area">
    <header class="topbar"><div class="breadcrumb">Jornada Lean / <strong>${crumb}</strong></div>
      <div class="top-meta"><span><i class="demo-dot"></i>Banco local ativo</span><i class="top-divider"></i><span>${formatDate(todayISO, { day: "numeric", month: "short", year: "numeric" })}</span></div>
    </header>${content}</section></div>`;
}

function pageHeading(eyebrow, title, subtitle, actions = "") {
  return `<div class="page-heading"><div><div class="eyebrow">${eyebrow}</div><h1>${title}</h1><p class="subtitle">${subtitle}</p></div>${actions ? `<div class="heading-actions">${actions}</div>` : ""}</div>`;
}

function dashboardStats() {
  const count = records.length;
  const comparable = records.filter((r) => deviation(r) !== null);
  const outliers = comparable.filter((r) => deviation(r) > 0).length;
  const average = records.reduce((sum, r) => sum + Number(r.seconds), 0) / (count || 1);
  const max = count ? Math.max(...records.map((r) => Number(r.seconds))) : 0;
  return `<div class="stats-grid">
    <article class="card stat-card"><div class="stat-top"><span>Ciclos registrados</span><span class="stat-icon">${icon("reset", 13)}</span></div><div class="stat-value">${count}<span class="stat-unit">ciclos</span></div><div class="stat-note">Salvos no banco local</div></article>
    <article class="card stat-card"><div class="stat-top"><span>Fora do padrão</span><span class="stat-icon alert">${icon("alert", 13)}</span></div><div class="stat-value">${outliers}<span class="stat-unit">ciclos</span></div><div class="stat-note warn-text">${comparable.length ? ((outliers / comparable.length) * 100).toFixed(1).replace(".", ",") : "0"}% dos ciclos com Tcy definido</div></article>
    <article class="card stat-card"><div class="stat-top"><span>Tempo médio</span><span class="stat-icon">${icon("clock", 13)}</span></div><div class="stat-value">${count ? average.toFixed(1).replace(".", ",") : "—"}<span class="stat-unit">${count ? "s" : ""}</span></div><div class="stat-note">Todos os ciclos registrados</div></article>
    <article class="card stat-card"><div class="stat-top"><span>Maior ciclo</span><span class="stat-icon warn">${icon("trend", 13)}</span></div><div class="stat-value">${count ? max.toFixed(1).replace(".", ",") : "—"}<span class="stat-unit">${count ? "s" : ""}</span></div><div class="stat-note">Todos os ciclos registrados</div></article>
  </div>`;
}

function chartMarkup() {
  const days = Array.from({ length: 7 }, (_, index) => {
    const date = new Date();
    date.setDate(date.getDate() - (6 - index));
    const iso = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
    return { iso, label: date.toLocaleDateString("pt-BR", { weekday: "short" }).replace(".", "") };
  });
  const averages = days.map(({ iso }) => ["P1", "P3"].map((post) => {
    const matching = records.filter((record) => record.date === iso && record.post === post);
    return matching.length ? matching.reduce((sum, record) => sum + Number(record.seconds), 0) / matching.length : 0;
  }));
  const maximum = Math.max(...averages.flat(), 0);
  if (!maximum) return '<div class="empty-state chart-empty">Registre ciclos para visualizar os tempos por posto.</div>';
  return `<div class="chart-grid">${averages.map(([p1, p3], i) => `<div class="chart-day"><span class="chart-bar" style="height:${p1 ? Math.max(6, p1 / maximum * 78) : 0}%"></span><span class="chart-bar alt" style="height:${p3 ? Math.max(6, p3 / maximum * 78) : 0}%"></span><span class="chart-label">${days[i].label}</span></div>`).join("")}</div>`;
}

function dashboardPost(post) {
  const latest = records.find((r) => r.post === post);
  const target = Number(settings.posts[post]?.tcy) || 0;
  const seconds = latest ? Number(latest.seconds) : 0;
  const delta = target ? seconds - target : null;
  const over = delta > 0;
  const width = target ? Math.min((seconds / target) * 100, 100) : 0;
  return `<div class="post-item"><div class="post-head"><span class="post-code">${post}</span><span class="post-label">Usinagem · posto ${post}</span>${latest ? statusMarkup({ ...latest, tcy: target }) : '<span class="status status-neutral">Sem dados</span>'}</div>
    <div class="post-time"><strong>${latest ? formatSeconds(seconds) : "—"}</strong><span>Tcy: ${target ? formatSeconds(target) : "não definido"}</span></div>
    <div class="progress-track"><div class="progress-fill ${over ? "over" : ""}" style="width:${width}%"></div></div>
    <div class="post-foot"><span>${latest ? (delta === null ? "Defina o Tcy para comparar este posto" : `${Math.abs(delta).toFixed(1).replace(".", ",")} s ${over ? "acima" : "abaixo"} do Tcy`) : "Registre um ciclo para exibir uma leitura"}</span><span>${latest ? "último ciclo" : ""}</span></div>
  </div>`;
}

function alertsPanel() {
  const recent = alerts.slice(0, 5);
  return `<section class="card alerts-card"><div class="table-header"><div><div class="card-title">Alertas de ciclo</div><p class="card-subtitle">${alerts.length} ciclo(s) acima do Tcy configurado</p></div><span class="alert-count">${alerts.length}</span></div>
    ${recent.length ? `<div class="alert-list">${recent.map((alert) => `<article class="alert-row ${alert.read ? "read" : ""}"><span class="alert-row-icon">${icon("alert", 14)}</span><div class="alert-row-content"><strong>${escapeHtml(alert.operator)} · posto ${escapeHtml(alert.post)}</strong><span>${formatSeconds(alert.seconds)} contra Tcy de ${formatSeconds(alert.tcy)} · desvio de ${formatSeconds(alert.seconds - alert.tcy)}</span><small>${formatDate(alert.date)} · ${escapeHtml(alert.time)}${alert.lot ? ` · Lote ${escapeHtml(alert.lot)}` : ""}</small></div>${alert.read ? '<span class="status status-neutral">Lido</span>' : `<button class="button button-small" data-alert-read="${escapeHtml(alert.id)}">Marcar lido</button>`}</article>`).join("")}</div>` : '<div class="empty-state alerts-empty">Nenhum ciclo acima do Tcy foi registrado.</div>'}
  </section>`;
}

function dashboardPage() {
  const latest = records.slice().sort((a, b) => `${b.date} ${b.time}`.localeCompare(`${a.date} ${a.time}`)).slice(0, 5);
  const notificationState = "Notification" in window
    ? Notification.permission === "granted" ? "Notificações ativadas" : "Ativar notificações"
    : "Notificações indisponíveis";
  const telegramButton = telegramStatus.available
    ? `<button class="button" id="connect-telegram" ${!telegramStatus.configured || telegramStatus.connected ? "disabled" : ""}>${icon("alert", 13)} ${telegramStatus.connected ? `Telegram conectado · ${escapeHtml(telegramStatus.recipient)}` : telegramStatus.configured ? `Conectar ${escapeHtml(telegramStatus.recipient)}` : "Telegram sem token"}</button>`
    : "";
  const actions = `<button class="button" data-route="historico">${icon("list", 13)} Ver histórico</button><button class="button" id="enable-notifications" ${!("Notification" in window) || Notification.permission === "denied" ? "disabled title=\"Notificações não disponíveis neste contexto do navegador\"" : ""}>${icon("alert", 13)} ${notificationState}</button>${telegramButton}<button class="button button-primary" data-route="registrar">${icon("plus", 13)} Registrar ciclo</button>`;
  const content = `<main class="content">
    ${pageHeading("VISÃO GERAL DA ESTAÇÃO", "Monitoramento de ciclos", "Acompanhe os tempos observados e a comparação com o Tcy de cada posto.", actions)}
    ${dashboardStats()}
    <div class="dashboard-grid">
      <section class="card card-pad chart-card"><div class="card-title">Tempo de ciclo por posto</div><p class="card-subtitle">Média diária dos últimos sete dias</p><div class="chart-wrap">${chartMarkup()}<div class="chart-legend"><span class="legend-item"><i class="legend-dot"></i>P1</span><span class="legend-item"><i class="legend-dot alt"></i>P3</span></div></div></section>
      <section class="card card-pad"><div class="table-header" style="padding:0"><div><div class="card-title">Postos monitorados</div><p class="card-subtitle">Comparação com os parâmetros configurados</p></div><a class="text-link" href="#/configuracoes">Configurar</a></div><div class="post-list">${dashboardPost("P1")}${dashboardPost("P3")}</div></section>
    </div>
    ${alertsPanel()}
    <section class="card table-card"><div class="table-header"><div><div class="card-title">Ciclos recentes</div><p class="card-subtitle">Últimos registros salvos no banco local</p></div><a class="text-link" href="#/historico">Abrir histórico ${icon("arrow", 12)}</a></div>
      ${latest.length ? `<div class="table-wrap"><table><thead><tr><th>Horário</th><th>Posto</th><th>Operação</th><th>Tempo</th><th>Tcy</th><th>Status</th><th>Operador</th></tr></thead><tbody>${latest.map((r) => recordRow(r)).join("")}</tbody></table></div>` : '<div class="empty-state">Nenhum ciclo registrado ainda. Crie um para começar.</div>'}
    </section>
    <p class="fine-print">Os dados são salvos localmente neste navegador. Um ciclo acima do Tcy é um alerta de desvio pontual e, isoladamente, não comprova um gargalo sistêmico.</p>
  </main>`;
  return shell(content, "Painel");
}

function cyclePage() {
  const running = Boolean(activeCycle);
  const recentCycle = records[0];
  const selectedPost = activeCycle?.post || recentCycle?.post || "";
  const selectedOperation = activeCycle?.operation
    || settings.posts[selectedPost]?.operation
    || records.find((record) => record.post === selectedPost)?.operation
    || "";
  const selectedOperator = activeCycle?.operator || recentCycle?.operator || "";
  const selectedShift = activeCycle?.shift || settings.shift || recentCycle?.shift || "";
  const operators = [...new Set(records.map((record) => record.operator).filter(Boolean))].slice(0, 20);
  const actions = `<button class="button" data-route="historico">Ver histórico</button>`;
  const content = `<main class="content">
    ${pageHeading("COLETA DE DADOS", "Registrar ciclo", "Os dados recentes são sugeridos automaticamente; confira antes de iniciar.", actions)}
    <div class="form-layout">
      <section class="card card-pad">
        <div class="card-title">Identificação do ciclo</div>
        <p class="card-subtitle" style="margin-bottom:17px">O ciclo é salvo automaticamente ao finalizar.</p>
        <form id="cycle-form">
          <div class="form-grid">
            <div class="field"><label for="cycle-post">Posto de usinagem</label><select id="cycle-post" required ${running ? "disabled" : ""}><option value="">Selecione um posto</option><option value="P1" ${selectedPost === "P1" ? "selected" : ""}>P1</option><option value="P3" ${selectedPost === "P3" ? "selected" : ""}>P3</option></select></div>
            <div class="field"><label for="cycle-operator">Operador</label><input id="cycle-operator" list="cycle-operators" placeholder="Nome do operador" value="${escapeHtml(selectedOperator)}" required ${running ? "disabled" : ""}><datalist id="cycle-operators">${operators.map((operator) => `<option value="${escapeHtml(operator)}"></option>`).join("")}</datalist></div>
            <div class="field"><label for="cycle-operation">Peça / operação</label><input id="cycle-operation" placeholder="Ex.: operação de usinagem" value="${escapeHtml(selectedOperation)}" required ${running ? "disabled" : ""}></div>
            <div class="field"><label for="cycle-lot">Peça / lote (opcional)</label><input id="cycle-lot" placeholder="Código da peça ou lote" value="${escapeHtml(activeCycle?.lot || "")}" ${running ? "disabled" : ""}></div>
            <div class="field"><label for="cycle-shift">Turno</label><select id="cycle-shift" required ${running ? "disabled" : ""}><option value="">Selecione o turno</option>${["Manhã", "Tarde", "Noite"].map((s) => `<option ${selectedShift === s ? "selected" : ""}>${s}</option>`).join("")}</select></div>
            <div class="field"><label for="cycle-date">Data</label><input id="cycle-date" type="date" value="${activeCycle?.date || todayISO}" required ${running ? "disabled" : ""}></div>
            <div class="field full"><label for="cycle-observation">Observações (opcional)</label><textarea id="cycle-observation" placeholder="Interrupções, condições atípicas ou outras informações" ${running ? "disabled" : ""}>${escapeHtml(activeCycle?.observation || "")}</textarea></div>
          </div>
          <div class="form-actions"><button class="button button-primary" id="start-cycle" type="button" ${running ? "disabled" : ""}>${icon("play", 13)} Iniciar ciclo</button><button class="button ${running ? "button-danger" : ""}" id="finish-cycle" type="button" ${running ? "" : "disabled"}>${icon("stop", 13)} Finalizar ciclo</button></div>
        </form>
        <p class="field-hint" style="margin:12px 0 0">O tempo é calculado pela diferença entre os horários de término e início. Interrupções devem ser descritas para apoiar a análise.</p>
      </section>
      <div style="display:grid;gap:14px">
        <section class="card card-pad"><div class="card-title">Como funciona</div><p class="card-subtitle">Fluxo previsto para a coleta</p><div class="steps">
          <div class="step"><span class="step-number">1</span><div><strong>Identifique o operador</strong><p>Associe o registro à pessoa responsável pelo ciclo.</p></div></div>
          <div class="step"><span class="step-number">2</span><div><strong>Selecione o posto</strong><p>Escolha P1, P3 ou outro posto cadastrado.</p></div></div>
          <div class="step"><span class="step-number">3</span><div><strong>Acione início e término</strong><p>Registre os eventos para calcular a duração em segundos.</p></div></div>
          <div class="step"><span class="step-number">4</span><div><strong>Compare com o Tcy</strong><p>O ciclo será classificado como conforme ou desvio.</p></div></div>
        </div></section>
        <section class="card timer-card"><div class="card-pad"><div id="timer-display" class="timer-display ${running ? "running" : ""}">${running ? elapsedLabel() : "—:—"}</div><div class="timer-label">${running ? "Ciclo em andamento" : "Nenhum ciclo em andamento"}</div><p class="timer-hint">${running ? `Posto ${activeCycle.post} · ${escapeHtml(activeCycle.operator)}` : "A contagem começa ao iniciar um ciclo."}</p></div></section>
      </div>
    </div>
    <p class="fine-print">O tempo é cronometrado pelo navegador; este registro é local e não substitui a validação do processo na estação.</p>
  </main>`;
  return shell(content, "Registrar ciclo");
}

function escapeHtml(value = "") {
  return String(value).replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char]);
}

function elapsedLabel() {
  if (!activeCycle) return "—:—";
  const total = Math.max(0, Math.floor((Date.now() - activeCycle.startedAt) / 1000));
  return `${String(Math.floor(total / 60)).padStart(2, "0")}:${String(total % 60).padStart(2, "0")}`;
}

function historyPageView() {
  const recordsToShow = filteredRecords || records;
  const pageSize = 8;
  const pages = Math.max(1, Math.ceil(recordsToShow.length / pageSize));
  historyPage = Math.min(historyPage, pages);
  const pageRecords = recordsToShow.slice((historyPage - 1) * pageSize, historyPage * pageSize);
  const actions = `<button class="button button-primary" data-route="registrar">${icon("plus", 13)} Registrar ciclo</button>`;
  const operators = [...new Set(records.map((record) => record.operator).filter(Boolean))].sort();
  const content = `<main class="content">
    ${pageHeading("CONSULTA DE REGISTROS", "Histórico de ciclos", "Consulte tempos, postos e desvios registrados ao longo do período.", actions)}
    <form class="card filters-card" id="history-filters">
      <div class="filter-field"><label for="filter-from">De</label><input id="filter-from" type="date"></div>
      <div class="filter-field"><label for="filter-to">Até</label><input id="filter-to" type="date"></div>
      <div class="filter-field"><label for="filter-post">Posto</label><select id="filter-post"><option value="">Todos os postos</option><option>P1</option><option>P3</option></select></div>
      <div class="filter-field"><label for="filter-operator">Operador</label><select id="filter-operator"><option value="">Todos os operadores</option>${operators.map((operator) => `<option>${escapeHtml(operator)}</option>`).join("")}</select></div>
      <button class="button button-primary" type="submit">Aplicar filtros</button><button class="button" id="clear-history-filters" type="button">Limpar</button>
    </form>
    <section class="card table-card">
      <div class="table-header"><div><div class="card-title">Ciclos recentes</div><p class="card-subtitle">Ordenados do mais recente</p></div></div>
      ${pageRecords.length ? `<div class="table-wrap"><table><thead><tr><th>Data</th><th>Início</th><th>Fim</th><th>Posto</th><th>Operação</th><th>Operador</th><th>Peça / lote</th><th>Turno</th><th>Tempo real</th><th>Tcy</th><th>Desvio</th><th>Status</th><th>Observações</th></tr></thead><tbody>${pageRecords.map((r) => recordRow(r, true)).join("")}</tbody></table></div>` : '<div class="empty-state">Nenhum ciclo encontrado. Registre um ciclo para iniciar o histórico.</div>'}
      <div class="table-footer"><span>Exibindo ${pageRecords.length ? (historyPage - 1) * pageSize + 1 : 0}–${Math.min(historyPage * pageSize, recordsToShow.length)} de ${recordsToShow.length} ciclos</span>
      <div class="pagination">${historyPage > 1 ? `<button class="page-btn" data-page="${historyPage - 1}" aria-label="Página anterior">‹</button>` : ""}${Array.from({ length: pages }, (_, i) => `<button class="page-btn ${historyPage === i + 1 ? "active" : ""}" data-page="${i + 1}">${i + 1}</button>`).join("")}${historyPage < pages ? `<button class="page-btn" data-page="${historyPage + 1}" aria-label="Próxima página">›</button>` : ""}</div></div>
    </section>
    <p class="fine-print">O histórico fica salvo no banco local deste navegador. Um desvio isolado não comprova a existência de gargalo.</p>
  </main>`;
  return shell(content, "Histórico");
}

function configPage() {
  const postCard = (post) => {
    const config = settings.posts[post] || { operation: "", tcy: "" };
    return `<div class="config-post"><div class="config-post-head"><span class="post-code">${post}</span><div><strong>Posto ${post}</strong></div></div>
      <div class="field"><label for="tcy-${post}">Tempo de ciclo padrão (Tcy), em segundos</label><input id="tcy-${post}" type="number" min="0.1" step="0.1" value="${config.tcy || ""}" placeholder="A definir (segundos)"></div>
    </div>`;
  };
  const content = `<main class="content">
    ${pageHeading("PARÂMETROS DA ESTAÇÃO", "Configurações", "Defina o tempo de ciclo padrão (Tcy) de cada posto.", `<button class="button" data-route="painel">Voltar ao painel</button>`)}
    <section class="card card-pad"><div class="card-title" style="margin-bottom:13px">Tempo de ciclo por posto</div>
      <form id="settings-form"><div class="config-list">${postCard("P1")}${postCard("P3")}</div>
        <div class="form-actions"><button class="button button-primary" type="submit">Salvar tempos</button><button class="button" type="reset">Limpar tempos</button></div>
      </form>
    </section>
    <p class="fine-print">Ciclos sem Tcy configurado são salvos, mas não geram comparação nem alerta.</p>
  </main>`;
  return shell(content, "Configurações");
}

function render() {
  const page = {
    painel: dashboardPage,
    registrar: cyclePage,
    historico: historyPageView,
    configuracoes: configPage,
  }[currentRoute];
  if (!page) {
    currentRoute = "painel";
    location.hash = "/painel";
    app.innerHTML = pageHeading("BANCO LOCAL", "Jornada Lean", "Abrindo o banco de dados…");
  } else {
    app.innerHTML = page();
  }
  bindPageEvents();
}

function bindPageEvents() {
  app.querySelectorAll("[data-route]").forEach((el) => el.addEventListener("click", (event) => {
    event.preventDefault();
    routeTo(el.dataset.route);
  }));

  const cycleForm = document.querySelector("#cycle-form");
  if (cycleForm) {
    document.querySelector("#start-cycle").addEventListener("click", () => startCycle().catch(handleDatabaseError));
    document.querySelector("#finish-cycle").addEventListener("click", () => finishCycle().catch(handleDatabaseError));
    document.querySelector("#cycle-post").addEventListener("change", updateOperationForPost);
  }

  const filters = document.querySelector("#history-filters");
  if (filters) {
    filters.addEventListener("submit", (event) => {
      event.preventDefault();
      const from = document.querySelector("#filter-from").value;
      const to = document.querySelector("#filter-to").value;
      const post = document.querySelector("#filter-post").value;
      const operator = document.querySelector("#filter-operator").value;
      filteredRecords = records.filter((r) => (!from || r.date >= from) && (!to || r.date <= to) && (!post || r.post === post) && (!operator || r.operator === operator));
      historyPage = 1;
      render();
      showToast(`${filteredRecords.length} registro(s) encontrado(s).`);
    });
    document.querySelector("#clear-history-filters").addEventListener("click", () => {
      filters.reset();
      filteredRecords = null;
      historyPage = 1;
      render();
      showToast("Filtros limpos.");
    });
  }
  document.querySelectorAll("[data-page]").forEach((button) => button.addEventListener("click", () => {
    historyPage = Number(button.dataset.page);
    render();
  }));
  document.querySelectorAll("[data-alert-read]").forEach((button) => button.addEventListener("click", () => markAlertRead(button.dataset.alertRead).catch(handleDatabaseError)));
  const notificationButton = document.querySelector("#enable-notifications");
  if (notificationButton) notificationButton.addEventListener("click", () => enableNotifications().catch(handleDatabaseError));
  const telegramButton = document.querySelector("#connect-telegram");
  if (telegramButton) telegramButton.addEventListener("click", () => connectTelegram().catch((error) => {
    console.error("Não foi possível conectar o Telegram.", error);
    showToast(error.message || "Falha ao conectar o Telegram.");
  }));

  const settingsForm = document.querySelector("#settings-form");
  if (settingsForm) {
    settingsForm.addEventListener("submit", (event) => saveSettings(event).catch(handleDatabaseError));
    settingsForm.addEventListener("reset", (event) => {
      event.preventDefault();
      settings = {
        ...settings,
        posts: Object.fromEntries(["P1", "P3"].map((post) => [
          post,
          { ...settings.posts[post], tcy: "" },
        ])),
      };
      persistSettings().then(() => {
        render();
        showToast("Tempos limpos.");
      }).catch(handleDatabaseError);
    });
  }
}

function updateOperationForPost() {
  const post = document.querySelector("#cycle-post").value;
  const lastOperation = records.find((record) => record.post === post)?.operation || "";
  document.querySelector("#cycle-operation").value = settings.posts[post]?.operation || lastOperation;
}

async function startCycle() {
  const post = document.querySelector("#cycle-post").value;
  const operator = document.querySelector("#cycle-operator").value.trim();
  const operation = document.querySelector("#cycle-operation").value.trim();
  const lot = document.querySelector("#cycle-lot").value.trim();
  const shift = document.querySelector("#cycle-shift").value;
  const date = document.querySelector("#cycle-date").value;
  if (!post || !operator || !operation || !shift || !date) {
    showToast("Preencha posto, operador, operação, turno e data para iniciar.");
    return;
  }
  activeCycle = {
    post, operator, operation, lot, shift, date,
    observation: document.querySelector("#cycle-observation").value.trim(),
    startedAt: Date.now(),
    startedTime: new Date().toLocaleTimeString("pt-BR", { hour12: false }),
  };
  await persistActiveCycle();
  render();
  showToast(`Ciclo iniciado no posto ${post}.`);
}

async function finishCycle() {
  if (!activeCycle) return;
  const endedAt = Date.now();
  const seconds = Math.max(0.1, (endedAt - activeCycle.startedAt) / 1000);
  const configuredTcy = Number(settings.posts[activeCycle.post]?.tcy);
  const tcy = Number.isFinite(configuredTcy) && configuredTcy > 0 ? configuredTcy : null;
  const record = {
    id: `cycle-${Date.now()}`,
    date: activeCycle.date,
    time: new Date(endedAt).toLocaleTimeString("pt-BR", { hour12: false }),
    startedTime: activeCycle.startedTime,
    startedAt: activeCycle.startedAt,
    endedAt,
    post: activeCycle.post,
    operation: activeCycle.operation,
    lot: activeCycle.lot,
    seconds: Number(seconds.toFixed(1)),
    tcy,
    operator: activeCycle.operator,
    shift: activeCycle.shift,
    observation: activeCycle.observation,
  };
  const delta = deviation(record);
  let newAlert = null;
  if (delta !== null && delta > 0) {
    newAlert = {
      id: `alert-${record.id}`,
      recordId: record.id,
      date: record.date,
      time: record.time,
      post: record.post,
      operator: record.operator,
      lot: record.lot,
      seconds: record.seconds,
      tcy: record.tcy,
      createdAt: Date.now(),
      read: false,
    };
  }
  await saveCompletedCycle(record, newAlert);
  records.unshift(record);
  activeCycle = null;
  if (newAlert) alerts.unshift(newAlert);
  const telegramResult = newAlert && telegramStatus.connected
    ? await sendTelegramAlert(record, delta)
    : null;
  render();
  if (delta !== null && delta > 0) {
    const message = `Alerta: ${record.operator}, posto ${record.post}, ${formatSeconds(record.seconds)} — ${formatSeconds(delta)} acima do Tcy.`;
    if (telegramResult?.sent) {
      showToast(`${message} Enviado para ${telegramStatus.recipient}.`);
    } else if (telegramResult?.error) {
      showToast(`${message} Falha no Telegram: ${telegramResult.error}`);
    } else if (telegramStatus.available && telegramStatus.configured) {
      showToast(`${message} Conecte ${telegramStatus.recipient} no painel para enviar.`);
    } else if (telegramStatus.available) {
      showToast(`${message} Configure o token do bot no servidor para enviar.`);
    } else {
      showToast(message);
    }
    sendBrowserNotification(record, delta);
  } else {
    showToast(delta === null ? "Ciclo salvo. Configure o Tcy do posto para ativar alertas." : "Ciclo salvo dentro do Tcy.");
  }
}

async function saveSettings(event) {
  event.preventDefault();
  const nextPosts = {};
  for (const post of ["P1", "P3"]) {
    const rawTcy = document.querySelector(`#tcy-${post}`).value;
    const tcy = rawTcy === "" ? "" : Number(rawTcy);
    if (tcy !== "" && (!Number.isFinite(tcy) || tcy <= 0)) {
      showToast(`Informe um Tcy válido, maior que zero, para ${post}.`);
      document.querySelector(`#tcy-${post}`).focus();
      return;
    }
    nextPosts[post] = {
      ...settings.posts[post],
      tcy,
    };
  }
  const nextSettings = {
    ...settings,
    posts: nextPosts,
  };
  await databaseRequest("settings", "readwrite", (store) => store.put({ id: "main", value: nextSettings }));
  settings = nextSettings;
  showToast("Tempos salvos no banco local.");
}

let timerInterval;
window.addEventListener("hashchange", () => {
  currentRoute = location.hash.replace("#/", "") || "painel";
  render();
});

function handleDatabaseError(error) {
  console.error("Operação no banco de dados falhou.", error);
  showToast(`Não foi possível salvar os dados: ${error.message || "erro no banco local"}`);
}

async function markAlertRead(id) {
  const alert = alerts.find((item) => item.id === id);
  if (!alert) return;
  const updated = { ...alert, read: true };
  await databaseRequest("alerts", "readwrite", (store) => store.put(updated));
  alerts = alerts.map((item) => item.id === id ? updated : item);
  render();
}

async function enableNotifications() {
  if (!("Notification" in window)) {
    showToast("Notificações do sistema não são suportadas neste navegador.");
    return;
  }
  const permission = await Notification.requestPermission();
  render();
  showToast(permission === "granted" ? "Notificações do sistema ativadas." : "Permissão para notificações não concedida.");
}

async function refreshTelegramStatus() {
  const isLocalServer = location.protocol === "http:"
    && ["localhost", "127.0.0.1"].includes(location.hostname);
  if (!isLocalServer) {
    telegramStatus = { available: false, configured: false, connected: false, recipient: "" };
    return;
  }
  try {
    const response = await fetch("/api/health", { cache: "no-store" });
    if (!response.ok) throw new Error(`O servidor local respondeu com HTTP ${response.status}.`);
    const status = await response.json();
    telegramStatus = {
      available: true,
      configured: Boolean(status.telegramConfigured),
      connected: Boolean(status.telegramConnected),
      recipient: status.recipient || "",
    };
  } catch (error) {
    console.warn("Servidor local do Telegram indisponível.", error.message);
    telegramStatus = { available: false, configured: false, connected: false, recipient: "" };
  }
}

async function connectTelegram() {
  const response = await fetch("/api/telegram/connect", { method: "POST" });
  const result = await response.json();
  if (!response.ok) throw new Error(result.error || "Não foi possível conectar o destinatário.");
  await refreshTelegramStatus();
  render();
  showToast(`Telegram conectado para ${result.recipient}.`);
}

async function sendTelegramAlert(record, delta) {
  try {
    const response = await fetch("/api/telegram/alert", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        operator: record.operator,
        post: record.post,
        operation: record.operation,
        lot: record.lot,
        shift: record.shift,
        date: record.date,
        startedTime: record.startedTime,
        time: record.time,
        seconds: record.seconds,
        tcy: record.tcy,
        deviation: delta,
      }),
    });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || `HTTP ${response.status}`);
    return { sent: true };
  } catch (error) {
    console.error("Ciclo salvo localmente, mas o alerta do Telegram falhou.", error);
    return { sent: false, error: error.message || "erro de conexão" };
  }
}

function sendBrowserNotification(record, delta) {
  if (!("Notification" in window) || Notification.permission !== "granted") return;
  try {
    new Notification(`Ciclo acima do Tcy · ${record.post}`, {
      body: `${record.operator}: ${formatSeconds(record.seconds)}, ${formatSeconds(delta)} acima do padrão.`,
      tag: record.id,
    });
  } catch (error) {
    console.error("Não foi possível exibir a notificação do sistema.", error);
  }
}

function showDatabaseError(error) {
  console.error("Não foi possível inicializar o banco de dados.", error);
  app.innerHTML = `<section class="database-error"><div class="brand-mark">!</div><h1>Banco de dados indisponível</h1><p>${escapeHtml(error.message || "Não foi possível abrir o banco local.")}</p><p>Abra o site em um navegador compatível com IndexedDB e tente novamente.</p><button class="button button-primary" id="retry-database">Tentar novamente</button></section>`;
  document.querySelector("#retry-database").addEventListener("click", () => {
    initializeDatabase().then(render).catch(showDatabaseError);
  });
}

initializeDatabase().then(() => {
  return refreshTelegramStatus();
}).then(() => {
  render();
  timerInterval = setInterval(() => {
    const display = document.querySelector("#timer-display");
    if (display && activeCycle) display.textContent = elapsedLabel();
  }, 250);
}).catch(showDatabaseError);
