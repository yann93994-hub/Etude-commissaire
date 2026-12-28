// ===============================
// MENU INTERACTIF
// ===============================
const navLinks = document.querySelectorAll('nav a');

navLinks.forEach(link => {
    link.style.transition = "transform 0.2s";

    link.addEventListener('mouseover', () => {
        link.style.transform = 'scale(1.1)';
    });

    link.addEventListener('mouseout', () => {
        link.style.transform = 'scale(1)';
    });
});

// ===============================
// BOUTON RETOUR EN HAUT
// ===============================
const toTop = document.createElement('div');
toTop.textContent = '▲';
Object.assign(toTop.style, {
    position: 'fixed',
    bottom: '20px',
    left: '20px',
    fontSize: '24px',
    background: '#1a2b49',
    color: 'white',
    padding: '10px 15px',
    borderRadius: '8px',
    cursor: 'pointer',
    display: 'none',
    zIndex: '999'
});
document.body.appendChild(toTop);

window.addEventListener('scroll', () => {
    toTop.style.display = window.scrollY > 300 ? 'block' : 'none';
});

toTop.addEventListener('click', () => {
    window.scrollTo({ top: 0, behavior: 'smooth' });
});

// ===============================
// WIDGET : CHAT EN DIRECT + RENDEZ-VOUS
// ===============================
(function () {
    const $ = id => document.getElementById(id);
    const widget = $("chat-widget"), panel = $("chat-panel"), btn = $("chat-button"), badge = $("chat-badge");
    if (!widget || !panel || !btn) return;

    const LS_KEY = "etude_chat_v1";
    let st = { token: null, name: "", lastId: 0, seenId: 0 };
    try { Object.assign(st, JSON.parse(localStorage.getItem(LS_KEY) || "{}")); } catch (e) {}
    const persist = () => { try { localStorage.setItem(LS_KEY, JSON.stringify(st)); } catch (e) {} };

    let win = { start: "07:00", end: "18:30" }, isOpen = false, view = "intro", msgs = [], appts = [], pollTimer = null, unread = 0;

    async function api(path, opts) {
        let r;
        try { r = await fetch(path, opts); } catch (e) { throw new Error("Connexion impossible. Vérifiez votre réseau."); }
        const data = await r.json().catch(() => ({}));
        if (!r.ok) { const err = new Error(data.error || "Erreur"); err.status = r.status; throw err; }
        return data;
    }
    const post = (path, body) => api(path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });

    // ---------- Affichage des vues ----------
    function show(v) {
        view = v;
        ["intro", "chat", "rdv"].forEach(n => { $("view-" + n).hidden = n !== v; });
    }

    function setOpen(o) {
        isOpen = o;
        panel.hidden = !o;
        widget.classList.toggle("open", o);
        if (o) {
            show(st.token ? (view === "rdv" ? "rdv" : "chat") : "intro");
            if (st.token) { st.seenId = st.lastId; persist(); updateBadge(); refresh(); scrollDown(true); }
        }
        schedulePoll();
    }
    btn.addEventListener("click", () => setOpen(true));
    $("chat-close").addEventListener("click", () => setOpen(false));

    function updateBadge() {
        unread = msgs.filter(m => m.from !== "client" && m.id > st.seenId).length;
        badge.hidden = unread === 0 || isOpen;
        badge.textContent = unread > 9 ? "9+" : unread;
    }

    // ---------- Démarrage de la discussion ----------
    $("view-intro").addEventListener("submit", async e => {
        e.preventDefault();
        const err = $("intro-error"); err.textContent = "";
        const b = e.target.querySelector("button"); b.disabled = true;
        try {
            const r = await post("/api/chat/start", { name: $("in-name").value, phone: $("in-phone").value });
            st = { token: r.token, name: $("in-name").value.trim(), lastId: 0, seenId: 0 }; persist();
            msgs = []; show("chat"); await refresh(); schedulePoll(); $("userMessage").focus();
        } catch (ex) { err.textContent = ex.message; }
        b.disabled = false;
    });

    // ---------- Messages ----------
    const fmtHour = iso => new Date(iso).toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" });
    function renderMsg(m) {
        const d = document.createElement("div");
        d.className = "msg " + m.from;
        d.textContent = m.text;
        if (m.from !== "system") { const s = document.createElement("small"); s.textContent = (m.from === "staff" ? "L'Étude · " : "") + fmtHour(m.at); d.appendChild(s); }
        return d;
    }
    function scrollDown(force) {
        const el = $("msgs");
        if (force || el.scrollHeight - el.scrollTop - el.clientHeight < 120) el.scrollTop = el.scrollHeight;
    }

    const hh = t => t.replace(":", "h");
    function renderBanner() {
        const el = $("appt-banner");
        const a = appts[0];
        if (!a) { el.hidden = true; return; }
        const d = new Date(a.date + "T00:00:00Z").toLocaleDateString("fr-FR", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" });
        el.className = a.status === "confirmed" ? "confirmed" : "";
        el.textContent = a.status === "confirmed"
            ? `✅ Rendez-vous confirmé : ${d} à ${a.time.replace(":", "h")}.`
            : `⏳ Demande de rendez-vous : ${d} (arrivée entre ${hh(win.start)} et ${hh(win.end)}), en attente de validation.`;
        const c = document.createElement("button"); c.type = "button"; c.textContent = "Annuler";
        c.onclick = async () => {
            if (!confirm("Annuler ce rendez-vous ?")) return;
            try { await post("/api/appointments/cancel", { token: st.token, id: a.id }); refresh(); } catch (ex) { alert(ex.message); }
        };
        el.appendChild(c); el.hidden = false;
    }

    let refreshing = false;
    async function refresh() {
        if (!st.token || refreshing) return;
        refreshing = true;
        try {
            const r = await api(`/api/chat/${st.token}?after=${st.lastId}`);
            const box = $("msgs");
            r.messages.forEach(m => { msgs.push(m); box.appendChild(renderMsg(m)); st.lastId = Math.max(st.lastId, m.id); });
            if (r.messages.length) { scrollDown(st.lastId === r.messages.length || r.messages.length === msgs.length); }
            if (r.window) win = r.window;
            appts = r.appointments; renderBanner();
            if (isOpen) st.seenId = st.lastId;
            persist(); updateBadge();
        } catch (ex) {
            if (ex.status === 404) { st = { token: null, name: "", lastId: 0, seenId: 0 }; persist(); msgs = []; $("msgs").innerHTML = ""; if (isOpen) show("intro"); }
        }
        refreshing = false;
    }

    function schedulePoll() {
        clearTimeout(pollTimer);
        if (!st.token) return;
        const delay = document.hidden ? 30000 : isOpen ? 3000 : 15000;
        pollTimer = setTimeout(async () => { await refresh(); schedulePoll(); }, delay);
    }

    $("chat-form").addEventListener("submit", async e => {
        e.preventDefault();
        const ta = $("userMessage"), text = ta.value.trim();
        if (!text) return;
        const b = $("sendChat"); b.disabled = true;
        try { await post("/api/message", { token: st.token, text }); ta.value = ""; await refresh(); scrollDown(true); }
        catch (ex) { alert(ex.message); }
        b.disabled = false; ta.focus();
    });
    $("userMessage").addEventListener("keydown", e => {
        if (e.key === "Enter" && !e.shiftKey && window.innerWidth > 600) { e.preventDefault(); $("chat-form").requestSubmit(); }
    });

    // ---------- Rendez-vous ----------
    let avail = null, chosen = null;
    const frLong = s => new Date(s + "T00:00:00Z").toLocaleDateString("fr-FR", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" });

    $("btn-rdv").addEventListener("click", async () => { show("rdv"); await loadCalendar(); });
    $("rdv-back").addEventListener("click", () => show("chat"));

    async function loadCalendar() {
        chosen = null; resetChoice();
        $("rdv-error").textContent = "";
        try { avail = await api("/api/availability"); } catch (ex) { $("rdv-error").textContent = ex.message; return; }
        win = avail.window;
        $("rdv-hint").innerHTML = `Arrivée entre <strong>${hh(win.start)} et ${hh(win.end)}</strong>. ${avail.capacity} personnes maximum par jour.`;
        const cal = $("cal"); cal.innerHTML = "";
        const first = avail.days[0].date;
        const lead = (new Date(first + "T00:00:00Z").getUTCDay() + 6) % 7; // lundi = 0
        for (let i = 0; i < lead; i++) { const s = document.createElement("span"); s.className = "empty"; cal.appendChild(s); }
        avail.days.forEach(d => {
            const b = document.createElement("button");
            b.type = "button"; b.dataset.date = d.date;
            b.className = d.status;
            const day = Number(d.date.slice(8));
            b.textContent = day;
            const sm = document.createElement("small");
            sm.textContent = day === 1 || d === avail.days[0]
                ? new Date(d.date + "T00:00:00Z").toLocaleDateString("fr-FR", { month: "short", timeZone: "UTC" })
                : (d.status === "open" ? d.left + " pl." : d.status === "full" ? "complet" : "");
            b.appendChild(sm);
            if (day === 1 || d === avail.days[0]) b.classList.add("month-start");
            b.disabled = d.status === "closed";
            b.setAttribute("aria-label", frLong(d.date) + (d.status === "open" ? ", " + d.left + " places" : d.status === "full" ? ", complet" : ", indisponible"));
            b.addEventListener("click", () => choose(d));
            cal.appendChild(b);
        });
    }

    function resetChoice() {
        ["rdv-info", "rdv-motif", "rdv-motif-label", "rdv-submit"].forEach(i => { $(i).hidden = true; });
        document.querySelectorAll(".cal .selected").forEach(x => x.classList.remove("selected"));
    }

    function choose(d) {
        chosen = d;
        document.querySelectorAll(".cal .selected").forEach(x => x.classList.remove("selected"));
        document.querySelector(`.cal [data-date="${d.date}"]`).classList.add("selected");
        const info = $("rdv-info");
        info.className = "rdv-info";
        if (d.status === "full") {
            const next = avail.days.find(x => x.date > d.date && x.status === "open");
            info.classList.add("warn");
            info.textContent = next
                ? `Le ${frLong(d.date)} est complet (${avail.capacity} personnes maximum). Si vous continuez, votre demande sera placée le ${frLong(next.date)}.`
                : `Le ${frLong(d.date)} est complet et aucun jour proche n'est disponible. Écrivez-nous dans le chat.`;
            const ok = !!next;
            $("rdv-submit").hidden = !ok; $("rdv-motif").hidden = !ok; $("rdv-motif-label").hidden = !ok;
        } else {
            info.textContent = `${frLong(d.date)} : arrivée entre ${hh(win.start)} et ${hh(win.end)} (${d.left} place${d.left > 1 ? "s" : ""} restante${d.left > 1 ? "s" : ""}). Votre demande sera validée par l'Étude, puis l'heure exacte vous sera confirmée ici.`;
            $("rdv-submit").hidden = false; $("rdv-motif").hidden = false; $("rdv-motif-label").hidden = false;
        }
        info.hidden = false;
        $("rdv-error").textContent = "";
    }

    $("rdv-submit").addEventListener("click", async () => {
        if (!chosen) return;
        const b = $("rdv-submit"); b.disabled = true; $("rdv-error").textContent = "";
        try {
            await post("/api/appointments", { token: st.token, date: chosen.date, motif: $("rdv-motif").value });
            $("rdv-motif").value = "";
            show("chat"); await refresh(); scrollDown(true);
        } catch (ex) { $("rdv-error").textContent = ex.message; if (ex.status === 400 || ex.status === 409) loadCalendar(); }
        b.disabled = false;
    });

    document.addEventListener("visibilitychange", schedulePoll);

    // Au chargement : reprise d'une discussion existante
    if (st.token) { refresh().then(schedulePoll); }
})();

/* =============================== */
/*     FOCUS CARD – VERSION PRO    */
/* =============================== */

const cards = document.querySelectorAll(".card");

// Création de l’overlay
const overlay = document.createElement("div");
overlay.className = "page-overlay";
document.body.appendChild(overlay);

let activeCard = null;

// Activation du focus
cards.forEach(card => {

    card.addEventListener("mouseenter", () => {
        if (window.innerWidth <= 768) return;

        activeCard = card;
        overlay.classList.add("active");
        card.classList.add("focused");
    });

});

// Fermeture au clic sur l’overlay
overlay.addEventListener("click", closeFocus);

// Fermeture automatique
function closeFocus() {
    if (!activeCard) return;

    activeCard.classList.add("closing");

    setTimeout(() => {
        activeCard.classList.remove("focused", "closing");
        overlay.classList.remove("active");
        activeCard = null;
    }, 200); // 0.2s fermeture
}


