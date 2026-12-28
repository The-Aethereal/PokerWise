// Runs before the first paint so the page never flashes in the wrong theme.
try {
  var saved = localStorage.getItem("pokerwise.theme");
  if (/^(emerald|velvet|ocean|ember|neon)$/.test(saved)) document.documentElement.dataset.theme = saved;
} catch (e) {
  // Storage is blocked. The default theme stays.
}
