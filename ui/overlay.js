const { invoke } = window.__TAURI__.core;
const lesson = new Lesson(document.getElementById("stage"), {
  host: window.CATLISH_CARD.host,
  width: window.CATLISH_CARD.host.character === "boss" ? 262 : 240,
  // The window lets clicks through everywhere except inside this rectangle
  onCard: (r) => invoke("card_area", { area: r && { x: r.x, y: r.y, width: r.width, height: r.height } }),
  onAnswer: (kind) => invoke("answered", { kind }),
  onLevel: (level) => invoke("choose_level", { level }),
  onDone: () => invoke("visit_done"),
});
document.addEventListener("contextmenu", (e) => e.preventDefault());
lesson.start(window.CATLISH_CARD);
