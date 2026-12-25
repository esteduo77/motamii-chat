import { createClient } from "@supabase/supabase-js";

const direct = document.getElementById("direct");
const spaces = document.getElementById("spaces");
const heading = document.getElementById("heading");
const empty = document.getElementById("empty");
function showSection(section) {
  const isDirect = section === "direct";
  direct.setAttribute("aria-pressed", String(isDirect));
  spaces.setAttribute("aria-pressed", String(!isDirect));
  heading.textContent = isDirect ? "Messages privés" : "Espaces";
  document.getElementById("requests").hidden = !isDirect;
  document.getElementById("space-area").hidden = isDirect;
  if (!isDirect) void loadSpaces();
  document.getElementById("contact-form").hidden = true;
  if (!isDirect && document.getElementById("thread")) closeThread();
  empty.textContent = isDirect ? "Aucune conversation à afficher pour le moment." : "Aucun espace à afficher pour le moment.";
}
direct.addEventListener("click", () => showSection("direct"));
spaces.addEventListener("click", () => showSection("spaces"));
showSection("direct");

const url = import.meta.env.VITE_SUPABASE_URL;
const key = import.meta.env.VITE_SUPABASE_ANON_KEY;
const form = document.getElementById("login");
const identity = document.getElementById("identity");
const logout = document.getElementById("logout");
const status = document.getElementById("status");
const client = url && key ? createClient(url, key, {
  auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true }
}) : null;

const profile = document.getElementById("profile");
const displayName = document.getElementById("display-name");
const shareCode = document.getElementById("share-code");
const copyCode = document.getElementById("copy-code");
let profileRequest = 0;
async function loadProfile(user) {
  const request = ++profileRequest;
  profile.hidden = true;
  shareCode.value = "";
  displayName.textContent = "";
  if (!user || !client) return;
  const { data, error } = await client.from("motamii_profiles")
    .select("display_name,share_code").eq("user_id", user.id).maybeSingle();
  if (request !== profileRequest) return;
  if (error || !data) {
    status.textContent = "Profil Motamii indisponible.";
    return;
  }
  displayName.textContent = data.display_name || "Compte Motamii";
  shareCode.value = data.share_code || "";
  copyCode.disabled = !shareCode.value;
  profile.hidden = false;
}
copyCode.addEventListener("click", async () => {
  try {
    await navigator.clipboard.writeText(shareCode.value);
    status.textContent = "Code copié.";
  } catch {
    shareCode.focus();
    shareCode.select();
    status.textContent = "Sélectionne et copie le code.";
  }
});
const newChat = document.getElementById("new-chat");
const contactForm = document.getElementById("contact-form");
const contactCode = document.getElementById("contact-code");
const contactStatus = document.getElementById("contact-status");
let currentUser = null;
newChat.addEventListener("click", () => {
  contactForm.hidden = !contactForm.hidden;
  contactStatus.textContent = "";
  if (!contactForm.hidden) contactCode.focus();
});
contactForm.addEventListener("submit", async event => {
  event.preventDefault();
  const code = contactCode.value.trim().toLowerCase();
  if (!currentUser) return;
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(code)) {
    contactStatus.textContent = "Le format du code est incorrect.";
  } else if (code === shareCode.value.toLowerCase()) {
    contactStatus.textContent = "C’est ton propre code.";
  } else {
    const userId = currentUser.id;
    const { data, error } = await client.rpc("chat_request_by_code", { code });
    if (currentUser?.id !== userId) return;
    contactStatus.textContent = error ? "Demandes indisponibles. Vérifie la configuration Supabase." : ({
      sent: "Demande envoyée.", not_found: "Compte introuvable.",
      self: "C’est ton propre code.", incoming: "Une demande de ce compte existe déjà.",
      exists: "Une demande a déjà été enregistrée."
    }[data] || "Demande indisponible.");
    void loadRequests();
  }
});
const requests = document.getElementById("requests");
const bell = document.getElementById("notifications-toggle");
const panel = document.getElementById("notifications-panel");
const notificationList = document.getElementById("notifications-list");
const notificationCount = document.getElementById("notifications-count");
bell.addEventListener("click", () => {
  panel.hidden = !panel.hidden;
  bell.setAttribute("aria-expanded", String(!panel.hidden));
});
function renderNotifications(rows, counts) {
  notificationList.replaceChildren();
  let total = 0;
  for (const r of rows) {
    const pending = r.state === "pending" && r.recipient_id === currentUser?.id;
    const unread = r.state === "accepted" ? (counts.get(r.id) || 0) : 0;
    if (!pending && !unread) continue;
    total += pending ? 1 : unread;
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = pending ? "Demande de " + r.other_name :
      r.other_name + " — " + unread + " message(s) non lu(s)";
    button.addEventListener("click", () => {
      panel.hidden = true;
      bell.setAttribute("aria-expanded", "false");
      direct.click();
      if (r.state === "accepted") openThread(r);
      else {
        closeThread();
        void loadRequests();
      }
    });
    notificationList.append(button);
  }
  notificationCount.textContent = total ? String(total) : "";
  if (!total) notificationList.textContent = "Aucune notification.";
}
const conversationSearch = document.createElement("input");
conversationSearch.type = "search";
conversationSearch.placeholder = "Rechercher un correspondant";
conversationSearch.setAttribute("aria-label", "Rechercher une conversation");
conversationSearch.className = "conversation-search";
conversationSearch.hidden = true;
requests.before(conversationSearch);
conversationSearch.addEventListener("input", () => {
  const query = conversationSearch.value.trim().toLocaleLowerCase("fr");
  for (const item of requests.children) {
    item.hidden = !item.dataset.contactName?.includes(query);
  }
});
let requestsVersion = 0;
async function loadRequests() {
  const version = ++requestsVersion;
  requests.replaceChildren();
  if (!currentUser) {
    renderNotifications([], new Map());
    panel.hidden = true;
    bell.setAttribute("aria-expanded", "false");
  }
  empty.hidden = false;
  if (!currentUser || !client) return;
  const [{ data, error }, unread] = await Promise.all([
    client.rpc("chat_list_contacts"), client.rpc("chat_unread_counts")
  ]);
  const counts = new Map((unread.data || []).map(row => [row.request_id, Number(row.unread_count)]));
  if (version !== requestsVersion) return;
  if (error) {
    requests.textContent = "Impossible de charger les demandes. Vérifie la migration Supabase.";
    return;
  }
  renderNotifications(data || [], counts);
  const rows = await Promise.all((data || []).map(async r => {
    if (r.state !== "accepted") return { ...r, latest: null };
    const { data: latest } = await client.from("chat_messages")
      .select("body,created_at").eq("request_id", r.id)
      .order("created_at", { ascending: false }).order("id", { ascending: false }).limit(1);
    return { ...r, latest: latest?.[0] || null };
  }));
  if (version !== requestsVersion) return;
  rows.sort((a, b) => Date.parse(b.latest?.created_at || b.created_at) - Date.parse(a.latest?.created_at || a.created_at));
  empty.hidden = Boolean(rows.length);
  for (const r of rows) {
    const item = document.createElement("article");
    item.dataset.contactName = (r.other_name || "").toLocaleLowerCase("fr");
    item.hidden = !item.dataset.contactName.includes(conversationSearch.value.trim().toLocaleLowerCase("fr"));
    const label = document.createElement("p");
    const incoming = r.recipient_id === currentUser.id;
    const state = {pending: incoming ? "Demande reçue" : "En attente", accepted: "Discussion acceptée", declined: "Demande refusée"}[r.state];
    label.textContent = r.other_name + " — " + state;
    const avatar = document.createElement("span");
    avatar.className = "initial-avatar";
    avatar.textContent = (r.other_name || "?").trim().slice(0, 1).toUpperCase();
    avatar.setAttribute("aria-hidden", "true");
    if (r.other_avatar) {
      try {
        const url = new URL(r.other_avatar);
        if (url.protocol === "https:") {
          const image = document.createElement("img");
          image.alt = "";
          image.src = url.href;
          image.addEventListener("load", () => avatar.replaceChildren(image), { once: true });
        }
      } catch { /* Conserver l'initiale si l'URL est invalide. */ }
    }
    const details = document.createElement("div");
    details.className = "request-details";
    details.append(label);
    item.append(avatar, details);
    if (incoming && r.state === "pending") {
      for (const [label, accept] of [["Accepter", true], ["Refuser", false]]) {
        const button = document.createElement("button");
        button.type = "button";
        button.textContent = label;
        button.addEventListener("click", async () => {
          item.querySelectorAll("button").forEach(b => b.disabled = true);
          const { data: ok, error } = await client.rpc("chat_answer_request", { request_id: r.id, accept_request: accept });
          if (error || !ok) {
            requests.textContent = "Impossible de traiter la demande.";
            return;
          }
          void loadRequests();
        });
        details.append(button);
      }
    }
    if (r.state === "accepted") {
      const open = document.createElement("button");
      open.type = "button";
      open.textContent = "Ouvrir la discussion";
      open.addEventListener("click", () => openThread(r));
      const preview = document.createElement("p");
      preview.className = "preview";
      preview.textContent = "Aucun message pour le moment.";
      const count = counts.get(r.id) || 0;
      if (count > 0) {
        const badge = document.createElement("strong");
        badge.className = "unread-badge";
        badge.textContent = ` · ${count} non lu${count > 1 ? "s" : ""}`;
        label.append(badge);
      }
      details.append(preview, open);
      if (r.latest) {
        preview.textContent = r.latest.body;
        const date = document.createElement("small");
        date.textContent = new Date(r.latest.created_at).toLocaleString("fr-FR");
        details.append(date);
      }
    }
    requests.append(item);
  }
}
document.getElementById("back-thread").addEventListener("click", () => {
  closeThread();
  void loadRequests();
});
const thread = document.getElementById("thread");
const threadName = document.getElementById("thread-name");
const messages = document.getElementById("messages");
const sendForm = document.getElementById("send-form");
const messageBody = document.getElementById("message-body");
const threadStatus = document.getElementById("thread-status");
let activeThread = null;
let threadVersion = 0;
let poll = null;
function closeThread() {
  activeThread = null;
  ++threadVersion;
  clearInterval(poll);
  poll = null;
  thread.hidden = true;
  conversationSearch.hidden = spaces.getAttribute("aria-pressed") === "true";
  requests.hidden = false;
  messages.replaceChildren();
  sendForm.reset();
  threadStatus.textContent = "";
}
function openThread(r) {
  closeThread();
  activeThread = r.id;
  threadName.textContent = r.other_name;
  thread.hidden = false;
  conversationSearch.hidden = true;
  requests.hidden = true;
  contactForm.hidden = true;
  void loadMessages();
  poll = setInterval(() => { void loadMessages(); }, 5000);
}
async function loadMessages() {
  const id = activeThread;
  const version = ++threadVersion;
  if (!id || !currentUser) return;
  const { data, error } = await client.from("chat_messages")
    .select("id,sender_id,body,created_at").eq("request_id", id)
    .order("created_at", { ascending: false }).order("id", { ascending: false }).limit(100);
  if (version !== threadVersion || activeThread !== id) return;
  if (error) { threadStatus.textContent = "Historique indisponible."; return; }
  const wasBottom = messages.scrollHeight - messages.scrollTop - messages.clientHeight < 40;
  const nodes = (data || []).slice().reverse().map(m => {
    const p = document.createElement("p");
    p.className = m.sender_id === currentUser.id ? "message mine" : "message";
    p.textContent = m.body;
    const time = document.createElement("small");
    time.textContent = new Date(m.created_at).toLocaleString("fr-FR");
    p.append(time);
    return p;
  });
  messages.replaceChildren(...nodes);
  if (data?.length) {
    await client.rpc("chat_mark_read", { p_request_id: id, p_message_id: data[0].id });
  }
  if (wasBottom) messages.scrollTop = messages.scrollHeight;
}
sendForm.addEventListener("submit", async event => {
  event.preventDefault();
  const id = activeThread, user = currentUser, body = messageBody.value.trim();
  if (!id || !user || !body) return;
  const button = sendForm.querySelector("button");
  button.disabled = true;
  threadStatus.textContent = "";
  try {
    const { error } = await client.from("chat_messages").insert({ request_id: id, sender_id: user.id, body });
    if (activeThread !== id || currentUser?.id !== user.id) return;
    if (error) { threadStatus.textContent = "Envoi impossible."; return; }
    messageBody.value = "";
    void loadMessages();
  } finally { button.disabled = false; }
});
let listPoll = null;
function renderUser(user) {
  if (currentUser?.id !== user?.id) closeThread();
  currentUser = user;
  clearInterval(listPoll);
  listPoll = user ? setInterval(() => {
    void loadRequests();
  }, 15000) : null;
  setTimeout(() => { void loadRequests(); }, 0);
  newChat.disabled = !user;
  document.getElementById("space-area").hidden = spaces.getAttribute("aria-pressed") !== "true" || !user;
  if (user && spaces.getAttribute("aria-pressed") === "true") setTimeout(() => { void loadSpaces(); }, 0);
  conversationSearch.hidden = !user || Boolean(activeThread) || spaces.getAttribute("aria-pressed") === "true";
  if (!user) {
    conversationSearch.value = "";
    contactForm.hidden = true;
    contactForm.reset();
    contactStatus.textContent = "";
  }
  status.textContent = "";
  void loadProfile(user);
  form.hidden = Boolean(user);
  identity.hidden = !user;
  logout.hidden = !user;
  identity.textContent = user ? "Connecté : " + (user.email || "Compte Motamii") : "";
}
if (!client) {
  form.hidden = true;
  status.textContent = "Connexion indisponible : configuration Motamii manquante.";
} else {
  client.auth.getSession().then(({ data, error }) => {
    if (error) status.textContent = error.message;
    else renderUser(data.session?.user ?? null);
  });
  client.auth.onAuthStateChange((_event, session) => renderUser(session?.user ?? null));
  form.addEventListener("submit", async event => {
    event.preventDefault();
    const submit = form.querySelector("button");
    submit.disabled = true;
    status.textContent = "";
    try {
      const fields = new FormData(form);
      const { error } = await client.auth.signInWithPassword({
        email: String(fields.get("email")).trim().toLowerCase(),
        password: String(fields.get("password"))
      });
      if (error) throw error;
      form.reset();
    } catch (error) {
      status.textContent = "Connexion impossible : " + error.message;
    } finally { submit.disabled = false; }
  });
  logout.addEventListener("click", async () => {
    const { error } = await client.auth.signOut({ scope: "local" });
    if (error) status.textContent = error.message;
  });
}

const spaceArea = document.getElementById("space-area");
const spaceList = document.getElementById("space-list");
const spaceForm = document.getElementById("space-form");
const spaceStatus = document.getElementById("space-status");
const spaceDetail = document.getElementById("space-detail");
let selectedSpace = null;
let spaceVersion = 0;
async function loadSpaces() {
  const version = ++spaceVersion;
  spaceList.replaceChildren();
  spaceDetail.replaceChildren();
  selectedSpace = null;
  if (!client || !currentUser) { spaceStatus.textContent = "Connecte-toi pour voir tes espaces."; return; }
  spaceStatus.textContent = "Chargement…";
  const { data, error } = await client.from("chat_spaces").select("id,name,image_url,owner_id,created_at").order("created_at", { ascending: false });
  if (version !== spaceVersion) return;
  spaceStatus.textContent = error ? "Espaces indisponibles : vérifie les migrations Supabase." : data?.length ? "" : "Aucun espace pour le moment.";
  for (const space of data || []) {
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = space.name;
    button.addEventListener("click", () => { void openSpace(space); });
    spaceList.append(button);
  }
}
async function openSpace(space) {
  selectedSpace = space.id;
  spaceDetail.replaceChildren();
  const title = document.createElement("h3");
  title.textContent = space.name;
  spaceDetail.append(title);
  if (space.image_url) {
    try {
      const url = new URL(space.image_url);
      if (url.protocol === "https:") {
        const img = document.createElement("img");
        img.src = url.href; img.alt = "Image de l’espace"; img.className = "space-image";
        spaceDetail.append(img);
      }
    } catch {}
  }
  const { data, error } = await client.rpc("chat_space_member_list", { p_space: space.id });
  if (selectedSpace !== space.id) return;
  if (error) { spaceStatus.textContent = "Membres indisponibles."; return; }
  const me = data?.find(m => m.user_id === currentUser?.id);
  const list = document.createElement("ul");
  for (const member of data || []) {
    const li = document.createElement("li");
    li.textContent = member.display_name + " — " + ({owner:"Propriétaire",admin:"Administrateur",member:"Membre"}[member.role] || member.role);
    if (me?.role === "owner" && member.role !== "owner") {
      const role = document.createElement("button");
      role.type = "button";
      role.textContent = member.role === "admin" ? "Rendre membre" : "Rendre administrateur";
      role.addEventListener("click", async () => {
        const { data: ok, error } = await client.rpc("chat_set_space_role", {p_space:space.id,p_user:member.user_id,p_role:member.role === "admin" ? "member" : "admin"});
        if (error || !ok) spaceStatus.textContent = "Modification impossible.";
        else void openSpace(space);
      });
      li.append(role);
    }
    list.append(li);
  }
  spaceDetail.append(list);
  if (me && ["owner","admin"].includes(me.role)) {
    const form = document.createElement("form");
    const label = document.createElement("label");
    label.textContent = "Code Motamii du membre à ajouter";
    const input = document.createElement("input");
    input.required = true; input.placeholder = "Code de partage";
    label.append(input);
    const button = document.createElement("button");
    button.textContent = "Ajouter le membre";
    form.append(label, button);
    form.addEventListener("submit", async e => {
      e.preventDefault();
      const {data: ok, error} = await client.rpc("chat_add_space_member", {p_space:space.id,p_code:input.value.trim()});
      if (error || !ok) spaceStatus.textContent = "Ajout impossible ou compte introuvable.";
      else { spaceStatus.textContent = "Membre ajouté."; void openSpace(space); }
    });
    spaceDetail.append(form);
  }
}
spaceForm.addEventListener("submit", async e => {
  e.preventDefault();
  if (!client || !currentUser) return;
  const name = document.getElementById("space-name").value.trim();
  const image = document.getElementById("space-image").value.trim() || null;
  const {error} = await client.rpc("chat_create_space", {p_name:name,p_image:image});
  if (error) { spaceStatus.textContent = "Création impossible. Vérifie le nom et les migrations."; return; }
  spaceForm.reset();
  void loadSpaces();
});
