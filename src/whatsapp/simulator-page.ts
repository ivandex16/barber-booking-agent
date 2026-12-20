// Página del simulador de WhatsApp (/dev/whatsapp). HTML + CSS + JS en un solo texto, sin dependencias.
// Muestra la conversación y deja escribir, tocar botones y abrir el enlace. En la demo pública
// (simulatorPage({ phone, ... })) el celular es fijo: lo asignó el servidor (ver demo.ts).

export interface DemoPageInfo {
  phone: string;
  messagesPerWindow: number;
}

/** La página; con `demo` se muestra el aviso de la demo y el celular asignado. */
export function simulatorPage(demo: DemoPageInfo | null): string {
  // JSON.stringify de datos del servidor (dígitos y un número): no hay texto del visitante aquí.
  return PAGE.replace("__SIM_DEMO__", JSON.stringify(demo));
}

const PAGE = /* html */ `<!doctype html>
<html lang="es">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>Simulador de WhatsApp · desarrollo</title>
<style>
  * { box-sizing: border-box; }
  body { margin: 0; font: 15px/1.4 system-ui, -apple-system, "Segoe UI", Roboto, sans-serif; background: #d1d7db; display: flex; justify-content: center; }
  .app { position: relative; overflow: hidden; width: 100%; max-width: 440px; height: 100dvh; display: flex; flex-direction: column; background: #efeae2; box-shadow: 0 0 24px rgb(0 0 0 / .15); }
  header { background: #008069; color: #fff; padding: 10px 14px; display: flex; gap: 10px; align-items: center; }
  header .avatar { width: 38px; height: 38px; border-radius: 50%; background: #25d366; display: grid; place-items: center; font-weight: 700; }
  header .who { flex: 1; } header .who b { display: block; } header .who small { opacity: .85; }
  header button { background: none; border: 1px solid rgb(255 255 255 / .5); color: #fff; border-radius: 6px; padding: 4px 8px; cursor: pointer; font-size: 12px; }
  .config { background: #f0f2f5; padding: 8px 12px; display: flex; gap: 8px; font-size: 13px; border-bottom: 1px solid #d1d7db; }
  .config label { display: flex; flex-direction: column; gap: 2px; flex: 1; color: #54656f; }
  .config input { border: 1px solid #d1d7db; border-radius: 6px; padding: 4px 6px; font: inherit; }
  .banner { background: #fff3c4; color: #5c4a00; font-size: 12px; padding: 6px 12px; text-align: center; }
  #chat { flex: 1; overflow-y: auto; padding: 12px; display: flex; flex-direction: column; gap: 6px; }
  .msg { max-width: 82%; padding: 6px 9px 4px; border-radius: 8px; box-shadow: 0 1px .5px rgb(11 20 26 / .13); white-space: pre-wrap; word-wrap: break-word; }
  .in { align-self: flex-end; background: #d9fdd3; }
  .out { align-self: flex-start; background: #fff; }
  .meta { font-size: 11px; color: #667781; text-align: right; margin-top: 2px; }
  .header-text { font-weight: 700; margin-bottom: 4px; }
  .footer-text { font-size: 12px; color: #667781; margin-top: 4px; }
  .actions { display: flex; flex-direction: column; margin: 6px -9px -4px; border-top: 1px solid #e9edef; }
  .actions button, .actions a { background: none; border: 0; border-top: 1px solid #e9edef; color: #0a7cff; padding: 9px; font: inherit; font-weight: 600; cursor: pointer; text-decoration: none; text-align: center; }
  .actions button:first-child, .actions a:first-child { border-top: 0; }
  .actions button:hover, .actions a:hover { background: #f5f6f6; }
  .actions button:disabled { color: #8696a0; cursor: default; background: none; }
  .note { align-self: center; background: #fff5c4; color: #54656f; font-size: 12px; padding: 4px 10px; border-radius: 6px; }
  img.media { max-width: 100%; border-radius: 6px; display: block; }
  form { display: flex; gap: 8px; padding: 8px; background: #f0f2f5; align-items: center; }
  form input { flex: 1; border: 0; border-radius: 20px; padding: 10px 14px; font: inherit; }
  form button { width: 42px; height: 42px; border-radius: 50%; border: 0; background: #008069; color: #fff; font-size: 18px; cursor: pointer; }
  .extra { display: flex; gap: 6px; padding: 0 8px 8px; background: #f0f2f5; font-size: 12px; }
  .extra button { border: 1px solid #d1d7db; background: #fff; border-radius: 14px; padding: 3px 10px; cursor: pointer; font-size: 12px; }
  /* Navegador interno de WhatsApp: la web se abre encima del chat */
  #webview { position: absolute; inset: 0; z-index: 10; display: flex; flex-direction: column; background: #fff; transform: translateY(100%); transition: transform .25s ease-out; }
  #webview.open { transform: translateY(0); }
  #webview .bar { display: flex; align-items: center; gap: 8px; padding: 8px 10px; background: #fff; border-bottom: 1px solid #e9edef; }
  #webview .bar button { background: none; border: 0; font-size: 20px; line-height: 1; padding: 4px 8px; cursor: pointer; color: #54656f; }
  #webview .bar .title { flex: 1; min-width: 0; }
  #webview .bar .title b { display: block; font-size: 14px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  #webview .bar .title small { display: block; font-size: 12px; color: #667781; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  #webview iframe { flex: 1; width: 100%; border: 0; }
  #error { color: #b00020; font-size: 12px; padding: 0 12px 6px; background: #f0f2f5; min-height: 0; }
</style>
</head>
<body>
<div class="app">
  <header>
    <div class="avatar">FB</div>
    <div class="who"><b>Barbería (bot)</b><small id="subtitle">Simulador de WhatsApp · desarrollo</small></div>
    <button id="reset" type="button" title="Borra la conversación del simulador">Limpiar</button>
  </header>
  <div class="config">
    <label>Tu celular (cliente)<input id="phone" value="3001234567" inputmode="numeric" maxlength="10" /></label>
    <label>Tu nombre en WhatsApp<input id="name" value="Mateo" maxlength="60" /></label>
  </div>
  <div class="banner" id="banner">Esto no usa Meta: los mensajes entran firmados por el webhook real y el bot responde aquí.</div>
  <div id="chat"></div>
  <div id="error"></div>
  <div class="extra">
    <span style="align-self:center;color:#54656f">Probar:</span>
    <button type="button" data-other="image">📷 foto</button>
    <button type="button" data-other="audio">🎤 audio</button>
  </div>
  <form id="form" autocomplete="off">
    <input id="text" placeholder="Escribe un mensaje (ej. hola)" />
    <button aria-label="Enviar">➤</button>
  </form>
  <div id="webview" aria-hidden="true">
    <div class="bar">
      <button type="button" id="wv-close" title="Cerrar y volver al chat" aria-label="Cerrar">✕</button>
      <div class="title"><b id="wv-title">Cargando…</b><small id="wv-host"></small></div>
      <button type="button" id="wv-reload" title="Recargar" aria-label="Recargar">⟳</button>
      <button type="button" id="wv-external" title="Abrir en el navegador" aria-label="Abrir en el navegador">↗</button>
    </div>
    <iframe id="wv-frame" title="Web de reservas"></iframe>
  </div>
</div>
<script>
  const $ = (id) => document.getElementById(id);
  // La página vive en /dev/whatsapp: las llamadas van a /dev/whatsapp/messages, /send, /reset.
  const base = location.pathname.replace(/\\/$/, "") + "/";
  // Fase 6a: ?shop=<slug> le escribe al "número" de otra barbería. Sin esto, la barbería por defecto.
  const shop = new URLSearchParams(location.search).get("shop");
  const shopQuery = shop ? "&shop=" + encodeURIComponent(shop) : "";
  const chat = $("chat");
  let lastId = 0;
  let loading = false;

  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
  // Formato de WhatsApp: *negrita*, _cursiva_ y enlaces.
  const fmt = (s) => esc(s)
    .replace(/\\*([^*\\n]+)\\*/g, "<b>$1</b>")
    .replace(/(^|\\s)_([^_\\n]+)_/g, "$1<i>$2</i>")
    .replace(/(https?:\\/\\/[^\\s<]+)/g, '<a href="$1" target="_blank" rel="noopener">$1</a>');
  const time = (iso) => new Date(iso).toLocaleTimeString("es-CO", { hour: "numeric", minute: "2-digit" });

  // Demo pública: el celular lo asignó el servidor (cookie firmada) y no se puede cambiar.
  const DEMO = __SIM_DEMO__;
  if (DEMO) {
    document.title = "Demo · chat de WhatsApp de Filo Barber Club";
    $("phone").value = DEMO.phone;
    $("phone").readOnly = true;
    $("name").value = "Invitado";
    $("subtitle").textContent = "Demo pública · simulador de WhatsApp";
    $("banner").innerHTML = "Demo pública: tu número <b>" + esc(DEMO.phone) + "</b> es inventado y las citas son de prueba (se borran en un día). Máximo " + Number(DEMO.messagesPerWindow) + " mensajes cada 10 minutos.";
    $("reset").title = "Borra tu conversación";
  }
  // Si la cookie venció (o el servidor se reinició), se recarga una vez para recibir una nueva.
  function reloadOnce() {
    if (sessionStorage.getItem("sim-reloaded")) {
      $("error").textContent = "Tu conversación venció: recarga la página.";
      return;
    }
    sessionStorage.setItem("sim-reloaded", "1");
    location.reload();
  }

  function bubble(cls, html, at) {
    const div = document.createElement("div");
    div.className = "msg " + cls;
    div.innerHTML = html + '<div class="meta">' + time(at) + (cls === "in" ? " ✓✓" : "") + "</div>";
    chat.appendChild(div);
    return div;
  }

  function renderIn(e) {
    const m = e.message;
    if (m.text) return bubble("in", fmt(m.text), e.at);
    if (m.button) return bubble("in", "↩︎ " + esc(m.button.title), e.at);
    return bubble("in", "<i>[" + esc(m.other) + "]</i>", e.at);
  }

  function renderOut(e) {
    const m = e.message;
    if (m.type === "text") return bubble("out", fmt(m.text.body), e.at);
    if (m.type === "image") {
      // Por URL (link) o subida antes al simulador (id → GET media/:id).
      const src = m.image.link || (m.image.id ? base + "media/" + encodeURIComponent(m.image.id) : "");
      return bubble("out", (src ? '<img class="media" src="' + esc(src) + '" alt="Imagen" onload="chat.scrollTop = chat.scrollHeight" />' : "<i>[imagen]</i>") + (m.image.caption ? "<div>" + fmt(m.image.caption) + "</div>" : ""), e.at);
    }
    if (m.type === "template") return bubble("out", "<i>[plantilla " + esc(m.template.name) + "]</i>", e.at);
    if (m.type === "interactive") {
      const it = m.interactive;
      let html = (it.header ? '<div class="header-text">' + esc(it.header.text) + "</div>" : "") + fmt(it.body.text) + (it.footer ? '<div class="footer-text">' + esc(it.footer.text) + "</div>" : "");
      if (it.type === "button") {
        html += '<div class="actions">' + it.action.buttons.map((b) => '<button type="button" data-id="' + esc(b.reply.id) + '" data-title="' + esc(b.reply.title) + '">' + esc(b.reply.title) + "</button>").join("") + "</div>";
      } else if (it.type === "cta_url") {
        html += '<div class="actions"><a data-webview href="' + esc(it.action.parameters.url) + '" target="_blank" rel="noopener">↗ ' + esc(it.action.parameters.display_text) + "</a></div>";
      }
      return bubble("out", html, e.at);
    }
    return bubble("out", "<i>[" + esc(m.type) + "]</i>", e.at);
  }

  async function poll() {
    if (loading) return;
    loading = true;
    try {
      const res = await fetch(base + "messages?after=" + lastId + "&phone=" + encodeURIComponent($("phone").value) + shopQuery);
      if (res.status === 401) return reloadOnce();
      sessionStorage.removeItem("sim-reloaded");
      const items = await res.json();
      const nearBottom = chat.scrollHeight - chat.scrollTop - chat.clientHeight < 80;
      for (const e of items) {
        (e.direction === "in" ? renderIn : renderOut)(e);
        lastId = Math.max(lastId, e.id);
      }
      if (items.length && nearBottom) chat.scrollTop = chat.scrollHeight;
    } catch (err) {
      $("error").textContent = "No hay conexión con la API.";
    } finally {
      loading = false;
    }
  }

  async function send(body) {
    $("error").textContent = "";
    const res = await fetch(base + "send", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ phone: $("phone").value, name: $("name").value, ...(shop ? { shop } : {}), ...body }) });
    const json = await res.json().catch(() => ({}));
    if (res.status === 401) return reloadOnce();
    if (res.status === 429 || json.error === "TEXT_TOO_LONG") $("error").textContent = json.message;
    else if (!res.ok) $("error").textContent = "Error: " + JSON.stringify(json.details ?? json);
    else if (!json.ok) $("error").textContent = "El webhook respondió " + json.webhookStatus + " (¿firma o configuración?)";
    setTimeout(poll, 150);
  }

  $("form").addEventListener("submit", (ev) => {
    ev.preventDefault();
    const text = $("text").value.trim();
    if (!text) return;
    $("text").value = "";
    send({ text });
  });
  // Navegador interno: como en WhatsApp, el enlace se abre encima del chat (no en otra pestaña).
  let webviewUrl = "";
  function openWebview(url) {
    webviewUrl = url;
    let host = url;
    try { host = new URL(url).host; } catch (e) {}
    $("wv-title").textContent = "Cargando…";
    $("wv-host").textContent = host;
    $("wv-frame").src = url;
    $("webview").classList.add("open");
    $("webview").setAttribute("aria-hidden", "false");
  }
  function closeWebview() {
    $("webview").classList.remove("open");
    $("webview").setAttribute("aria-hidden", "true");
    // Se descarga la web al terminar la animación, como cuando cierras el navegador de WhatsApp.
    setTimeout(() => { if (!$("webview").classList.contains("open")) $("wv-frame").src = "about:blank"; }, 300);
    setTimeout(poll, 100);
  }
  $("wv-frame").addEventListener("load", () => {
    // La web está en otro puerto (otro origen): si el navegador no deja leer el título, se deja el dominio.
    try { $("wv-title").textContent = $("wv-frame").contentDocument.title || "Reservar cita"; }
    catch (e) { $("wv-title").textContent = "Reservar cita"; }
  });
  $("wv-close").addEventListener("click", closeWebview);
  $("wv-reload").addEventListener("click", () => { $("wv-frame").src = webviewUrl; });
  $("wv-external").addEventListener("click", () => window.open(webviewUrl, "_blank", "noopener"));
  document.addEventListener("keydown", (ev) => { if (ev.key === "Escape" && $("webview").classList.contains("open")) closeWebview(); });

  chat.addEventListener("click", (ev) => {
    const link = ev.target.closest("a[data-webview]");
    if (link) {
      ev.preventDefault();
      openWebview(link.href);
      return;
    }
    const b = ev.target.closest("button[data-id]");
    if (!b) return;
    send({ button: { id: b.dataset.id, title: b.dataset.title } });
  });
  document.querySelectorAll("[data-other]").forEach((b) => b.addEventListener("click", () => send({ other: b.dataset.other })));
  $("reset").addEventListener("click", async () => {
    await fetch(base + "reset", { method: "POST" });
    chat.innerHTML = ""; lastId = 0;
  });
  $("phone").addEventListener("change", () => { chat.innerHTML = ""; lastId = 0; poll(); });

  poll();
  setInterval(poll, 1000);
</script>
</body>
</html>`;
