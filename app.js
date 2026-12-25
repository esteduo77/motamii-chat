import { mountGroupCalls } from "./group-calls.js";
import { initCalls } from "./calls.js";
import { createClient } from "@supabase/supabase-js";

let spacePoll = null;
let spaceMessageVersion = 0;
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
  else stopSpacePoll();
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
let directNotificationTotal = 0;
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
  directNotificationTotal = total;
  notificationCount.textContent = total ? String(total) : "";
  if (!total) notificationList.textContent = "Aucune notification.";
  renderSpaceNotices();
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
  void refreshSpaceNotifications();
  const presence = await getContactPresence();
  if (version !== requestsVersion) return;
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
      const activity = document.createElement("small");
      activity.className = "contact-activity";
      activity.textContent = presenceLabel(presence.get(r.id));
      details.append(activity, preview, open);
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
messageBody.required = false;
const threadStatus = document.getElementById("thread-status");
const attachmentInput = document.createElement("input");
attachmentInput.type = "file";
attachmentInput.setAttribute("aria-label", "Joindre un fichier (10 Mo maximum)");
sendForm.insertBefore(attachmentInput, sendForm.querySelector('button[type="submit"]'));
async function saveAttachment(file, messageId, isSpace, userId) {
  const path = userId + "/" + crypto.randomUUID();
  const bucket = client.storage.from("chat-attachments");
  const {error: uploadError} = await bucket.upload(path, file, {contentType:file.type || "application/octet-stream"});
  if (uploadError) throw uploadError;
  const {error} = await client.from("chat_attachments").insert({
    [isSpace ? "space_message_id" : "direct_message_id"]: messageId,
    uploader_id:userId, object_path:path, file_name:file.name.slice(0,255) || "fichier",
    mime_type:file.type || "application/octet-stream", size_bytes:file.size
  });
  if (error) { await bucket.remove([path]); throw error; }
}
async function renderAttachments(nodes, rows, isSpace) {
  if (!rows.length) return;
  const field = isSpace ? "space_message_id" : "direct_message_id";
  const {data,error} = await client.from("chat_attachments")
    .select("object_path,file_name,mime_type," + field).in(field, rows.map(m => m.id));
  if (error || !data) return;
  const byId = new Map(rows.map((m,i) => [m.id,nodes[i]]));
  await Promise.all(data.map(async a => {
    const node = byId.get(a[field]);
    if (!node) return;
    const {data:signed} = await client.storage.from("chat-attachments").createSignedUrl(a.object_path, 120);
    if (!signed?.signedUrl) return;
    const link = document.createElement("a");
    link.href = signed.signedUrl; link.textContent = "Télécharger : " + a.file_name;
    link.download = a.file_name; link.target = "_blank"; link.rel = "noopener noreferrer";
    const wrap = document.createElement("div"); wrap.className = "chat-attachment";
    if (["image/png","image/jpeg","image/webp","image/gif"].includes(a.mime_type)) {
      const img = document.createElement("img"); img.src = signed.signedUrl;
      img.alt = a.file_name; img.loading = "lazy"; wrap.append(img);
    }
    wrap.append(link); node.append(wrap);
  }));
}
function validAttachment(file) { return !file || (file.size > 0 && file.size <= 10485760); }
let directReply = null;
let activeThread = null;
let threadVersion = 0;
let poll = null;
function closeThread() {
  activeThread = null;
  directReply = null;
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
  void refreshThreadPresence();
  thread.hidden = false;
  conversationSearch.hidden = true;
  requests.hidden = true;
  contactForm.hidden = true;
  void loadMessages();
  poll = setInterval(() => { void loadMessages(); void refreshThreadPresence(); }, 5000);
}
async function loadMessages() {
  const id = activeThread;
  const version = ++threadVersion;
  if (!id || !currentUser) return;
  const { data, error } = await client.from("chat_messages")
    .select("id,sender_id,body,created_at,reply_to,edited_at,deleted_at").eq("request_id", id)
    .order("created_at", { ascending: false }).order("id", { ascending: false }).limit(100);
  if (version !== threadVersion || activeThread !== id) return;
  if (error) { threadStatus.textContent = "Historique indisponible."; return; }
  const wasBottom = messages.scrollHeight - messages.scrollTop - messages.clientHeight < 40;
  const reactions = await getReactions(false, data || []);
  if (version !== threadVersion || activeThread !== id) return;
  const nodes = (data || []).slice().reverse().map(m => {
    const p = document.createElement("p");
    p.className = m.sender_id === currentUser.id ? "message mine" : "message";
    p.textContent = m.body;
    const time = document.createElement("small");
    time.textContent = new Date(m.created_at).toLocaleString("fr-FR");
    p.append(time);
    addMessageActions(p,m,false,data || [],reactions, target => {
      directReply = target;
      messageBody.placeholder = "Réponse à : " + target.body.slice(0,80);
      messageBody.focus();
    }, () => { void loadMessages(); }, threadStatus);
    return p;
  });
  messages.replaceChildren(...nodes);
  void renderAttachments(nodes, (data || []).slice().reverse(), false);
  if (data?.length) {
    await client.rpc("chat_mark_read", { p_request_id: id, p_message_id: data[0].id });
  }
  if (wasBottom) messages.scrollTop = messages.scrollHeight;
}
sendForm.addEventListener("submit", async event => {
  event.preventDefault();
  const id = activeThread, user = currentUser, body = messageBody.value.trim();
  const file = attachmentInput.files[0];
  if (!id || !user || (!body && !file)) return;
  if (!validAttachment(file)) { threadStatus.textContent = "Fichier vide ou supérieur à 10 Mo."; return; }
  const button = sendForm.querySelector("button");
  button.disabled = true;
  threadStatus.textContent = "";
  try {
    const { data: sent, error } = await client.from("chat_messages").insert({ request_id: id, sender_id: user.id, body: body || "📎 Pièce jointe", reply_to: directReply?.id || null }).select("id").single();
    if (activeThread !== id || currentUser?.id !== user.id) return;
    if (error) { threadStatus.textContent = "Envoi impossible."; return; }
    if (file) {
      try { await saveAttachment(file, sent.id, false, user.id); }
      catch { threadStatus.textContent = "Message envoyé, mais fichier non joint. Réessaie avec un nouveau message."; }
    }
    attachmentInput.value = "";
    messageBody.value = "";
    directReply = null;
    messageBody.placeholder = "";
    void loadMessages();
  } finally { button.disabled = false; }
});
let listPoll = null;
function renderUser(user) {
  if (currentUser?.id !== user?.id) { closeThread(); stopSpacePoll(); ++spaceVersion; spaceDetail.replaceChildren(); spaceList.replaceChildren(); selectedSpace = null; }
  currentUser = user;
  clearInterval(listPoll);
  listPoll = user ? setInterval(() => {
    void loadRequests();
    void refreshSpaceNotifications();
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
  stopSpacePoll();
  spaceList.replaceChildren();
  const invites = document.createElement("section");
  invites.id = "space-invitations";
  spaceList.append(invites);
  void loadSpaceInvitations(invites);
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
    if (member.role !== "owner" && member.user_id !== currentUser?.id && (me?.role === "owner" || (me?.role === "admin" && member.role === "member"))) {
      const remove = document.createElement("button");
      remove.textContent = "Retirer";
      remove.addEventListener("click", async () => {
        if (!confirm("Retirer ce membre de l’espace ?")) return;
        const {data,error} = await client.rpc("chat_remove_space_member",{p_space:space.id,p_user:member.user_id});
        if (error || !data) spaceStatus.textContent = "Retrait impossible."; else void openSpace(space);
      });
      li.append(remove);
    }
    list.append(li);
  }
  spaceDetail.append(list);
  if (me && me.role !== "owner") {
    const leave = document.createElement("button");
    leave.textContent = "Quitter cet espace";
    leave.addEventListener("click", async () => {
      if (!confirm("Quitter cet espace ?")) return;
      const {data,error} = await client.rpc("chat_remove_space_member",{p_space:space.id,p_user:currentUser.id});
      if (error || !data) spaceStatus.textContent = "Impossible de quitter cet espace.";
      else { void loadSpaces(); void refreshSpaceNotifications(); }
    });
    spaceDetail.append(leave);
  }
  mountGroupCalls(spaceDetail, client, () => currentUser, space.id);
  startSpaceMessages(space);
  if (me && ["owner","admin"].includes(me.role)) {
    const settings = document.createElement("details");
    const summary = document.createElement("summary");
    summary.textContent = "Paramètres de l’espace";
    const edit = document.createElement("form");
    const nameLabel = document.createElement("label");
    nameLabel.textContent = "Nom de l’espace";
    const nameInput = document.createElement("input");
    nameInput.required = true; nameInput.maxLength = 80; nameInput.value = space.name;
    nameLabel.append(nameInput);
    const imageLabel = document.createElement("label");
    imageLabel.textContent = "URL HTTPS de l’image (vide pour supprimer)";
    const imageInput = document.createElement("input");
    imageInput.type = "url"; imageInput.maxLength = 2048; imageInput.value = space.image_url || "";
    imageLabel.append(imageInput);
    const save = document.createElement("button");
    save.textContent = "Enregistrer";
    const editStatus = document.createElement("p");
    editStatus.setAttribute("role","status");
    edit.append(nameLabel,imageLabel,save,editStatus);
    edit.addEventListener("submit",async e => {
      e.preventDefault();
      save.disabled = true;
      const name = nameInput.value.trim(), image = imageInput.value.trim() || null;
      const {data:ok,error} = await client.rpc("chat_update_space",{p_space:space.id,p_name:name,p_image:image});
      save.disabled = false;
      if (selectedSpace !== space.id) return;
      if (error || !ok) { editStatus.textContent = "Modification impossible. Vérifie le nom et l’URL HTTPS."; return; }
      void loadSpaces();
      void openNotifiedSpace(space);
    });
    const pending = document.createElement("section");
    const pendingTitle = document.createElement("h4");
    pendingTitle.textContent = "Invitations en attente";
    const pendingList = document.createElement("div");
    pending.append(pendingTitle,pendingList);
    async function refreshPending() {
      const {data,error} = await client.rpc("chat_pending_space_invitations",{p_space:space.id});
      if (selectedSpace !== space.id) return;
      pendingList.replaceChildren();
      if (error || !data?.length) { pendingList.textContent = error ? "Invitations indisponibles." : "Aucune invitation en attente."; return; }
      for (const invite of data) {
        const row = document.createElement("p");
        row.textContent = invite.display_name + " ";
        const cancel = document.createElement("button");
        cancel.type = "button"; cancel.textContent = "Annuler l’invitation";
        cancel.addEventListener("click",async () => {
          cancel.disabled = true;
          const {data:ok,error} = await client.rpc("chat_cancel_space_invitation",{p_space:space.id,p_user:invite.user_id});
          if (error || !ok) { spaceStatus.textContent = "Annulation impossible."; cancel.disabled = false; }
          else void refreshPending();
        });
        row.append(cancel); pendingList.append(row);
      }
    }
    settings.append(summary,edit);
    spaceDetail.append(settings,pending);
    void refreshPending();
    const form = document.createElement("form");
    const label = document.createElement("label");
    label.textContent = "Code Motamii de la personne à inviter";
    const input = document.createElement("input");
    input.required = true; input.placeholder = "Code de partage";
    label.append(input);
    const button = document.createElement("button");
    button.textContent = "Envoyer une invitation";
    form.append(label, button);
    form.addEventListener("submit", async e => {
      e.preventDefault();
      const {data: ok, error} = await client.rpc("chat_add_space_member", {p_space:space.id,p_code:input.value.trim()});
      if (error || !ok) spaceStatus.textContent = "Invitation impossible : compte introuvable, déjà membre ou déjà invité.";
      else { spaceStatus.textContent = "Invitation envoyée."; void openSpace(space); }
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

let spaceNotificationVersion = 0;
let spaceNotices = [];
let groupCallNotices = [];
let groupNoticeBusy = false;
let spaceInvitations = [];
function stopSpacePoll() {
  clearInterval(spacePoll);
  spacePoll = null;
  ++spaceMessageVersion;
}
function startSpaceMessages(space) {
  stopSpacePoll();
  let reply = null;
  const section = document.createElement("section");
  section.className = "space-messages";
  const title = document.createElement("h4");
  title.textContent = "Messages de l’espace";
  const history = document.createElement("div");
  history.className = "space-history";
  history.setAttribute("role", "log");
  const form = document.createElement("form");
  const label = document.createElement("label");
  label.textContent = "Ton message";
  const input = document.createElement("textarea");
  input.required = false; input.maxLength = 4000; input.rows = 3;
  label.append(input);
  const send = document.createElement("button");
  send.textContent = "Envoyer";
  const status = document.createElement("p");
  status.setAttribute("role","status");
  const fileInput = document.createElement("input");
  fileInput.type = "file"; fileInput.setAttribute("aria-label","Joindre un fichier (10 Mo maximum)");
  form.append(label,fileInput,send,status);
  section.append(title,history,form);
  spaceDetail.append(section);
  async function refresh() {
    const version = ++spaceMessageVersion;
    const {data,error} = await client.rpc("chat_space_history_v2",{p_space:space.id});
    if (version !== spaceMessageVersion || selectedSpace !== space.id) return;
    if (error) { status.textContent = "Messages indisponibles."; return; }
    const atBottom = history.scrollHeight - history.scrollTop - history.clientHeight < 40;
    const reactions = await getReactions(true, data || []);
    if (version !== spaceMessageVersion || selectedSpace !== space.id) return;
    const nodes = (data || []).map(m => {
      const row = document.createElement("article");
      row.className = m.sender_id === currentUser?.id ? "message mine" : "message";
      const author = document.createElement("strong");
      author.textContent = m.display_name || "Compte Motamii";
      const body = document.createElement("p");
      body.textContent = m.body;
      const date = document.createElement("small");
      date.textContent = new Date(m.created_at).toLocaleString("fr-FR");
      row.append(author,body,date);
      if (m.avatar) {
        try {
          const url = new URL(m.avatar);
          if (url.protocol === "https:") {
            const img = document.createElement("img");
            img.src = url.href; img.alt = ""; img.className = "space-author-avatar";
            row.prepend(img);
          }
        } catch {}
      }
      addMessageActions(row,m,true,data || [],reactions,target => {
        reply = target;
        input.placeholder = "Réponse à : " + target.body.slice(0,80);
        input.focus();
      }, () => { void refresh(); }, status);
      return row;
    });
    history.replaceChildren(...nodes);
    void renderAttachments(nodes, data || [], true);
    if (atBottom) history.scrollTop = history.scrollHeight;
    if (data?.length && document.visibilityState === "visible") {
      await client.rpc("chat_space_mark_read",{p_space:space.id,p_message:data[data.length-1].id});
      void refreshSpaceNotifications();
    }
  }
  form.addEventListener("submit",async e => {
    e.preventDefault();
    const body = input.value.trim(), user = currentUser;
    const file = fileInput.files[0];
    if ((!body && !file) || !user || selectedSpace !== space.id) return;
    if (!validAttachment(file)) { status.textContent = "Fichier vide ou supérieur à 10 Mo."; return; }
    send.disabled = true;
    const {data:sent,error} = await client.from("chat_space_messages").insert({space_id:space.id,sender_id:user.id,body:body || "📎 Pièce jointe",reply_to:reply?.id || null}).select("id").single();
    send.disabled = false;
    if (selectedSpace !== space.id) return;
    if (error) { status.textContent = "Envoi impossible."; return; }
    status.textContent = "";
    if (file) {
      try { await saveAttachment(file,sent.id,true,user.id); }
      catch { status.textContent = "Message envoyé, mais fichier non joint. Réessaie avec un nouveau message."; }
    }
    fileInput.value = ""; input.value = ""; input.placeholder = ""; reply = null;
    void refresh();
  });
  void refresh();
  spacePoll = setInterval(() => { if (document.visibilityState === "visible") void refresh(); },5000);
}
async function refreshSpaceNotifications() {
  const version = ++spaceNotificationVersion;
  if (!client || !currentUser) { spaceNotices = []; spaceInvitations = []; return; }
  const invitations = await client.rpc("chat_my_space_invitations");
  if (version !== spaceNotificationVersion) return;
  spaceInvitations = invitations.error ? [] : (invitations.data || []);
  const {data,error} = await client.rpc("chat_space_unread");
  if (version !== spaceNotificationVersion || error) return;
  const {data: all} = await client.from("chat_spaces").select("id,name");
  if (version !== spaceNotificationVersion) return;
  spaceNotices = (data || []).map(row => ({
    space: (all || []).find(s => s.id === row.space_id),
    count: Number(row.unread_count)
  })).filter(n => n.space && n.count);
  renderSpaceNotices();
}
function renderSpaceNotices() {
  notificationList.querySelectorAll(".space-notice,.invitation-notice,.group-call-notice").forEach(n => n.remove());
  notificationCount.textContent = directNotificationTotal ? String(directNotificationTotal) : "";
  if (!spaceNotices.length && !spaceInvitations.length && !groupCallNotices.length) {
    if (!directNotificationTotal && !notificationList.children.length) notificationList.textContent = "Aucune notification.";
    return;
  }
  if (notificationList.textContent === "Aucune notification.") notificationList.replaceChildren();
  for (const n of groupCallNotices) {
    const button = document.createElement("button");
    button.type = "button"; button.className = "group-call-notice";
    button.textContent = "Appel " + (n.mode === "video" ? "vidéo" : "audio") + " — " + n.space.name;
    button.addEventListener("click",() => {
      panel.hidden = true; bell.setAttribute("aria-expanded","false");
      spaces.click(); void openNotifiedSpace(n.space);
    });
    notificationList.append(button);
  }
  for (const invite of spaceInvitations) {
    const button = document.createElement("button");
    button.className = "invitation-notice";
    button.textContent = "Invitation : " + invite.name;
    button.addEventListener("click", () => { panel.hidden = true; bell.setAttribute("aria-expanded","false"); spaces.click(); });
    notificationList.append(button);
  }
  for (const n of spaceNotices) {
    const button = document.createElement("button");
    button.type = "button"; button.className = "space-notice";
    button.textContent = n.space.name + " — " + n.count + " message(s) non lu(s)";
    button.addEventListener("click",() => {
      panel.hidden = true; bell.setAttribute("aria-expanded","false");
      spaces.click();
      // Charger la liste avant d'ouvrir l'espace choisi.
      void openNotifiedSpace(n.space);
    });
    notificationList.append(button);
  }
  const directCount = directNotificationTotal;
  notificationCount.textContent = String(directCount + groupCallNotices.length + spaceInvitations.length + spaceNotices.reduce((a,n) => a+n.count,0));
}
async function openNotifiedSpace(space) {
  const version = ++spaceVersion;
  if (!currentUser) return;
  const {data} = await client.from("chat_spaces").select("id,name,image_url").eq("id",space.id).maybeSingle();
  if (version !== spaceVersion || spaces.getAttribute("aria-pressed") !== "true" || !data) return;
  await openSpace(data);
}

async function loadSpaceInvitations(container) {
  const {data,error} = await client.rpc("chat_my_space_invitations");
  if (!container.isConnected) return;
  container.replaceChildren();
  if (error) { container.textContent = "Invitations indisponibles."; return; }
  for (const invite of data || []) {
    const row = document.createElement("p");
    row.textContent = "Invitation à rejoindre " + invite.name + " ";
    for (const [label,accept] of [["Accepter",true],["Refuser",false]]) {
      const button = document.createElement("button");
      button.type = "button"; button.textContent = label;
      button.addEventListener("click",async () => {
        row.querySelectorAll("button").forEach(b => b.disabled = true);
        const {data:ok,error} = await client.rpc("chat_answer_space_invitation",{p_space:invite.space_id,p_accept:accept});
        if (error || !ok) { spaceStatus.textContent = "Réponse impossible."; row.querySelectorAll("button").forEach(b => b.disabled = false); return; }
        void loadSpaces(); void refreshSpaceNotifications();
      });
      row.append(button);
    }
    container.append(row);
  }
}

async function getReactions(space, rows) {
  if (!rows.length) return [];
  const {data} = await client.rpc("chat_reaction_list",{p_space:space,p_ids:rows.map(m => m.id)});
  return data || [];
}
function addMessageActions(row,m,space,rows,reactions,onReply,refresh,status) {
  if (m.deleted_at) return;
  if (m.reply_to) {
    const quote = document.createElement("small");
    const original = rows.find(x => x.id === m.reply_to);
    quote.textContent = "↪ " + (original ? original.body.slice(0,100) : "Message précédent");
    row.prepend(quote);
  }
  if (m.edited_at) {
    const edited = document.createElement("small"); edited.textContent = "Modifié"; row.append(edited);
  }
  const actions = document.createElement("div");
  actions.className = "message-actions";
  const button = (label,fn) => {
    const b = document.createElement("button"); b.type = "button"; b.textContent = label;
    b.addEventListener("click",fn); actions.append(b); return b;
  };
  button("Répondre",() => onReply(m));
  for (const emoji of ["👍","❤️","😂","🎉","😮","😢"]) {
    const reaction = reactions.find(x => x.message_id === m.id && x.emoji === emoji);
    const b = button(emoji + (reaction ? " " + reaction.total : ""),async () => {
      b.disabled = true;
      const {data,error} = await client.rpc("chat_toggle_reaction",{p_space:space,p_id:m.id,p_emoji:emoji});
      if (error || !data) status.textContent = "Réaction impossible.";
      b.disabled = false; refresh();
    });
    b.setAttribute("aria-pressed",String(Boolean(reaction?.mine)));
  }
  if (m.sender_id === currentUser?.id) {
    button("Modifier",async () => {
      const body = window.prompt("Modifier ton message",m.body);
      if (body === null || !body.trim() || body.trim().length > 4000) return;
      const {data,error} = await client.rpc("chat_message_action",{p_space:space,p_id:m.id,p_body:body,p_delete:false});
      if (error || !data) status.textContent = "Modification impossible.";
      else refresh();
    });
    button("Supprimer",async () => {
      if (!window.confirm("Supprimer ce message ?")) return;
      const {data,error} = await client.rpc("chat_message_action",{p_space:space,p_id:m.id,p_body:null,p_delete:true});
      if (error || !data) status.textContent = "Suppression impossible.";
      else refresh();
    });
  }
  row.append(actions);
}

const activityLine = document.createElement("small");
activityLine.className = "contact-activity";
activityLine.setAttribute("role","status");
threadName.after(activityLine);
let typingUntil = 0;
let lastTypingRequest = null;
let presenceBusy = false;
function presenceLabel(p) {
  if (!p) return "Activité indisponible";
  if (p.typing) return "En train d’écrire…";
  if (p.online) return "🟢 En ligne";
  if (!p.last_seen) return "⚪ Hors ligne";
  return "⚪ Dernière activité : " + new Date(p.last_seen).toLocaleString("fr-FR");
}
async function getContactPresence() {
  if (!client || !currentUser) return new Map();
  const {data} = await client.rpc("chat_contact_presence");
  return new Map((data || []).map(p => [p.request_id,p]));
}
async function refreshThreadPresence() {
  const id = activeThread;
  if (!id) { activityLine.textContent = ""; return; }
  const p = await getContactPresence();
  if (activeThread === id) activityLine.textContent = presenceLabel(p.get(id));
}
async function pingPresence() {
  if (!client || !currentUser || presenceBusy || document.visibilityState !== "visible") return;
  const id = activeThread;
  const typing = Boolean(id && Date.now() < typingUntil && messageBody.value.trim());
  presenceBusy = true;
  try {
    await client.rpc("chat_presence_ping",{p_request:typing ? id : null,p_typing:typing});
    lastTypingRequest = typing ? id : null;
  } finally { presenceBusy = false; }
}
messageBody.addEventListener("input",() => {
  typingUntil = Date.now() + 4000;
  if (!lastTypingRequest && activeThread) void pingPresence();
});
sendForm.addEventListener("submit",() => { typingUntil = 0; });
setInterval(() => { void pingPresence(); }, 3000);
document.addEventListener("visibilitychange",() => {
  if (document.visibilityState === "visible") { void pingPresence(); void refreshThreadPresence(); }
});

initCalls(client, () => currentUser, () => activeThread);

// Appels de groupe : notifications dans la cloche, sans rejoindre automatiquement.
async function refreshGroupCallNotices() {
  if (!client || !currentUser || document.visibilityState !== "visible") {
    if (groupCallNotices.length) { groupCallNotices = []; renderSpaceNotices(); }
    return;
  }
  if (groupNoticeBusy) return;
  groupNoticeBusy = true;
  const userId = currentUser.id;
  try {
    const {data: calls,error} = await client.from("chat_group_calls").select("id,space_id,mode").eq("ended",false);
    if (error || currentUser?.id !== userId) return;
    let next = [];
    if (calls?.length) {
      const ids = calls.map(c => c.id);
      const {data: participants,error: pe} = await client.from("chat_group_participants").select("call_id,user_id").in("call_id",ids).gte("seen_at",new Date(Date.now()-30000).toISOString());
      if (pe) return;
      const active = calls.filter(c => participants.some(p => p.call_id === c.id) && !participants.some(p => p.call_id === c.id && p.user_id === userId));
      const {data: spacesData,error: se} = await client.from("chat_spaces").select("id,name").in("id",active.map(c => c.space_id));
      if (se) return;
      next = active.map(c => ({...c,space: (spacesData || []).find(s => s.id === c.space_id)})).filter(c => c.space);
    }
    if (currentUser?.id !== userId) return;
    groupCallNotices = next;
    renderSpaceNotices();
  } finally { groupNoticeBusy = false; }
}
setInterval(() => void refreshGroupCallNotices(), 5000);
