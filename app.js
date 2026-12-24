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
contactForm.addEventListener("submit", event => {
  event.preventDefault();
  const code = contactCode.value.trim().toLowerCase();
  if (!currentUser) return;
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(code)) {
    contactStatus.textContent = "Le format du code est incorrect.";
  } else if (code === shareCode.value.toLowerCase()) {
    contactStatus.textContent = "C’est ton propre code.";
  } else {
    contactStatus.textContent = "Code valide. La recherche de correspondants n’est pas encore activée.";
  }
});
function renderUser(user) {
  currentUser = user;
  newChat.disabled = !user;
  if (!user) {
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
