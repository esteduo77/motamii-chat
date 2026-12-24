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
