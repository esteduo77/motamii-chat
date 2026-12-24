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

function renderUser(user) {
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
