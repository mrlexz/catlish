/* The cat's room, drawn in SVG: window with shutters, view by time of day, lantern, shelf objects. */
(function () {
  const INK = "#3a2b33";
  const SKIES = {
    morning: { sky: ["#bfe3ea", "#fdeccb"], far: "#a9c3b4", wall: "#e9b44c", roof: "#c8694a", glass: "#8fb3bd" },
    day: { sky: ["#7cc7e0", "#d8f0ec"], far: "#8fbfa0", wall: "#f0c062", roof: "#c25a3c", glass: "#7da7b5" },
    dusk: { sky: ["#6f5f9c", "#f6a25f"], far: "#7a5f86", wall: "#c98348", roof: "#8f4138", glass: "#ffd87a" },
    night: { sky: ["#141b3d", "#3b4a86"], far: "#27315f", wall: "#59527e", roof: "#3f3560", glass: "#ffd87a" },
  };
  const timeOfDay = (h) => (h < 5 || h >= 19 ? "night" : h < 10 ? "morning" : h < 17 ? "day" : "dusk");

  const bloom = (x, y, r, s, c) => `<g transform="translate(${x} ${y}) rotate(${r}) scale(${s})" fill="${c}"><path d="M0 0C-9 -4 -8 -15 0 -17C8 -15 9 -4 0 0Z"/><path d="M0 0C-9 -4 -8 -15 0 -17C8 -15 9 -4 0 0Z" transform="rotate(120)"/><path d="M0 0C-9 -4 -8 -15 0 -17C8 -15 9 -4 0 0Z" transform="rotate(240)"/><circle r="2.6" fill="#fff3c9"/></g>`;
  const leaf = (x, y, r) => `<path transform="translate(${x} ${y}) rotate(${r})" d="M0 0C5 -9 16 -9 22 0C16 9 5 9 0 0Z" fill="#3f8a5c"/>`;

  function view(time) {
    const c = SKIES[time], night = time === "night";
    const stars = [[104, 158], [139, 189], [171, 150], [232, 210], [118, 226], [200, 236], [150, 252]].map(([x, y], i) => `<circle cx="${x}" cy="${y}" r="${i % 3 ? 1.5 : 2.3}" fill="#fff6d8"/>`).join("");
    const body = night ? `<path d="M222 158a22 22 0 1 0 14 34a18 18 0 0 1 -14 -34Z" fill="#ffeeb8"/>`
      : `<circle cx="${time === "morning" ? 112 : time === "dusk" ? 208 : 218}" cy="${time === "day" ? 172 : 262}" r="${time === "day" ? 20 : 25}" fill="${time === "dusk" ? "#ffd36b" : "#fff0b0"}"/>`;
    const cloud = (x, y, s) => `<path transform="translate(${x} ${y}) scale(${s})" d="M0 0C-12 0 -12 -15 0 -15C3 -27 21 -27 25 -16C39 -18 42 0 28 0Z" fill="#fff" opacity="${time === "day" ? 0.9 : 0.55}"/>`;
    const pane = (x, y) => `<rect x="${x}" y="${y}" width="15" height="21" rx="2" fill="${c.glass}"/>`;
    return `<svg viewBox="0 0 340 580" width="340" height="580">
      <defs><linearGradient id="sky" x2="0" y2="1"><stop stop-color="${c.sky[0]}"/><stop offset="1" stop-color="${c.sky[1]}"/></linearGradient>
        <clipPath id="open"><rect x="85" y="130" width="170" height="290"/></clipPath>
        <radialGradient id="glow"><stop stop-color="#ffcf6b" stop-opacity=".6"/><stop offset="1" stop-color="#ffcf6b" stop-opacity="0"/></radialGradient></defs>
      <g clip-path="url(#open)">
        <rect x="85" y="130" width="170" height="290" fill="url(#sky)"/>
        ${night ? stars : ""}${body}${night ? "" : cloud(108, 210, 0.9) + cloud(196, 236, 0.7)}
        <path d="M85 330Q120 288 160 316T255 300V420H85Z" fill="${c.far}"/>
        <path d="M85 345H142V420H85Z" fill="${c.wall}"/><path d="M80 347L98 318H134L150 347Z" fill="${c.roof}"/>
        <path d="M190 330H255V420H190Z" fill="${c.wall}"/><path d="M181 332L202 300H262V332Z" fill="${c.roof}"/>
        ${pane(98, 358)}${pane(120, 358)}${pane(206, 344)}${pane(230, 344)}
        <path d="M85 292Q170 316 255 278" fill="none" stroke="${INK}" stroke-width="1.6" opacity=".6"/>
      </g>
      <rect x="85" y="130" width="170" height="290" fill="none" stroke="${INK}" stroke-width="17"/>
      <rect x="85" y="130" width="170" height="290" fill="none" stroke="var(--trim)" stroke-width="10"/>
      <rect x="60" y="414" width="220" height="20" rx="4" fill="var(--trim)" stroke="${INK}" stroke-width="3.5"/>
      <path d="M78 436H262L254 450H86Z" fill="${INK}" opacity=".16"/>
    </svg>`;
  }

  function front(time, host = {}) {
    if (host.character === "boss") return office(time, host.name);
    const lit = time === "night" || time === "dusk";
    const slats = (x) => [0, 1].map((k) => Array.from({ length: 8 }, (_, i) => `<path d="M${x + 11} ${151 + k * 142 + i * 14}h40" stroke="#1f5c43" stroke-width="5" stroke-linecap="round"/>`).join("")).join("");
    const shutter = (x, side) => `<g class="shutter ${side}"><rect x="${x}" y="126" width="62" height="298" rx="4" fill="#2f8060" stroke="${INK}" stroke-width="3.5"/>
      <rect x="${x + 6}" y="139" width="50" height="126" rx="3" fill="#276e52"/><rect x="${x + 6}" y="281" width="50" height="126" rx="3" fill="#276e52"/>${slats(x)}</g>`;
    const pink = ["#d9376e", "#e85a8a", "#c42a60"];
    const vine = [[70, 112], [88, 100], [104, 118], [122, 104], [140, 119], [60, 134], [47, 118], [156, 106], [77, 128], [112, 96], [38, 140], [174, 117], [57, 100], [30, 164], [42, 178]];
    return `<svg viewBox="0 0 340 580" width="340" height="580">
      ${shutter(15, "left")}${shutter(263, "right")}
      <g>${[[60, 118, 200], [92, 112, 20], [128, 112, -30], [150, 116, 25], [40, 150, 110], [168, 112, 0], [76, 106, -60], [36, 172, 70]].map((l) => leaf(...l)).join("")}
        ${vine.map(([x, y], i) => bloom(x, y, i * 47, 0.62 + (i % 3) * 0.12, pink[i % 3])).join("")}</g>
      <g class="lantern">${lit ? `<circle cx="292" cy="72" r="84" fill="url(#glow)"/>` : ""}
        <path d="M292 0V40" stroke="${INK}" stroke-width="3"/>
        <path d="M292 104V128M286 106V122M298 106V122" stroke="#e8b23c" stroke-width="3" stroke-linecap="round"/>
        <ellipse cx="292" cy="72" rx="32" ry="29" fill="${lit ? "#ff7b45" : "#d8432f"}" stroke="${INK}" stroke-width="3.5"/>
        <path d="M292 43C276 52 276 92 292 101C308 92 308 52 292 43Z" fill="${lit ? "#ffb257" : "#e65a3d"}" stroke="${INK}" stroke-width="2" stroke-opacity=".45"/>
        <rect x="278" y="38" width="28" height="8" rx="3" fill="#e8b23c" stroke="${INK}" stroke-width="3"/><rect x="278" y="98" width="28" height="8" rx="3" fill="#e8b23c" stroke="${INK}" stroke-width="3"/></g>
    </svg>`;
  }

  /* The boss's office: blinds, a clock that is right, a plant and a name on the desk. */
  function office(time, name) {
    const now = new Date(), turn = (deg, r, w) => `<path d="M297 60V${60 - r}" transform="rotate(${deg} 297 60)" stroke="${INK}" stroke-width="${w}" stroke-linecap="round"/>`;
    const ticks = Array.from({ length: 12 }, (_, i) => `<path d="M297 34V${i % 3 ? 37 : 40}" transform="rotate(${i * 30} 297 60)" stroke="${INK}" stroke-width="2.4" stroke-linecap="round"/>`).join("");
    const blade = (d, c) => `<path d="${d}" fill="${c}" stroke="${INK}" stroke-width="3" stroke-linejoin="round"/>`;
    const sign = document.createElement("b");
    sign.textContent = name;
    return `<svg viewBox="0 0 340 580" width="340" height="580">
      <rect x="66" y="100" width="208" height="22" rx="5" fill="#34466b" stroke="${INK}" stroke-width="3.5"/>
      ${[0, 1].map((i) => `<rect x="${74 + i * 3}" y="${122 + i * 7}" width="${192 - i * 6}" height="7" fill="#f3ead9" stroke="${INK}" stroke-width="2.5"/>`).join("")}
      <path d="M262 122V214" stroke="${INK}" stroke-width="2.2"/><circle cx="262" cy="217" r="4.5" fill="#d9434e" stroke="${INK}" stroke-width="2.2"/>
      <circle cx="297" cy="60" r="33" fill="#fffaf0" stroke="${INK}" stroke-width="4"/>${ticks}
      ${turn((now.getHours() % 12) * 30 + now.getMinutes() / 2, 13, 4.4)}${turn(now.getMinutes() * 6, 20, 3.2)}<circle cx="297" cy="60" r="3" fill="#d9434e"/>
      ${blade("M36 478C10 452 6 420 12 392C30 412 40 444 40 478Z", "#3f8a5c")}${blade("M40 478C28 436 34 396 50 366C62 402 60 442 48 478Z", "#4fa06c")}${blade("M48 478C54 446 66 420 86 406C86 438 72 464 54 480Z", "#3f8a5c")}
      <path d="M16 476H76L68 541H24Z" fill="#d97b4a" stroke="${INK}" stroke-width="3.5" stroke-linejoin="round"/><path d="M12 474H80V488H12Z" fill="#e8925f" stroke="${INK}" stroke-width="3.5" stroke-linejoin="round"/>
      <g><path d="M112 441L108 468H232L228 441Z" fill="#e8b23c" stroke="${INK}" stroke-width="3.5" stroke-linejoin="round"/><path d="M104 468H236V476H104Z" fill="${INK}"/>
        <text x="170" y="460" text-anchor="middle" fill="${INK}" style="font:800 15px ui-rounded,'SF Pro Rounded',system-ui" ${name.length > 11 ? 'textLength="108" lengthAdjust="spacingAndGlyphs"' : ""}>${sign.innerHTML}</text></g>
    </svg>`;
  }

  const o = (inner) => `<svg viewBox="0 0 72 64" width="72" height="64" stroke="${INK}" stroke-width="3" stroke-linejoin="round" stroke-linecap="round">${inner}</svg>`;
  const OBJECTS = {
    work: o(`<path d="M26 22V14a4 4 0 0 1 4-4H42a4 4 0 0 1 4 4V22" fill="none"/><rect x="8" y="21" width="56" height="41" rx="6" fill="#b3623a"/><path d="M8 36Q36 50 64 36" fill="none"/><rect x="30" y="37" width="12" height="11" rx="2.5" fill="#f3c553"/>`),
    travel: o(`<path d="M20 62H50M35 62V54" fill="none"/><path d="M52 10A27 27 0 0 1 35 55" fill="none" stroke-width="4"/><circle cx="33" cy="28" r="21" fill="#5cb3cf"/><path d="M20 17Q30 12 32 20T24 32Q17 30 14 24ZM38 27Q50 24 51 33Q46 43 40 42Q41 34 38 27Z" fill="#7cb865" stroke-width="2"/>`),
    technology: o(`<rect x="13" y="16" width="46" height="34" rx="4" fill="#4a4358"/><rect x="18" y="21" width="36" height="24" rx="1.5" fill="#8fe0d0" stroke-width="2"/><path d="M29 28L24 33L29 38M43 28L48 33L43 38M38 26L34 40" fill="none" stroke-width="2.4"/><path d="M5 52H67L63 62H9Z" fill="#c9c2d3"/>`),
    health: o(`<path d="M36 22C28 13 10 17 11 36C12 51 23 63 31 62C34 61 38 61 41 62C49 63 60 51 61 36C62 17 44 13 36 22Z" fill="#dc4437"/><path d="M36 22C36 14 38 9 42 5" fill="none"/><path d="M42 12C47 3 57 4 61 7C57 16 48 17 42 12Z" fill="#5fae58"/><path d="M20 32C20 27 23 25 26 24" stroke="#fff" fill="none" stroke-width="3.5"/>`),
    feelings: o(`<rect x="7" y="18" width="58" height="44" rx="4" fill="#fff6e6"/><path d="M8 60L29 40M64 60L43 40" fill="none" stroke-width="2.4"/><path d="M8 20L36 46L64 20" fill="#ffe3cf"/><path d="M36 38C24 30 28 20 36 26C44 20 48 30 36 38Z" fill="#e5486a" stroke-width="2.4"/>`),
  };
  OBJECTS.company = o(`<path d="M38 28H63V62H38Z" fill="#d98a5b"/><path d="M12 9H44V62H12Z" fill="#5c86b8"/><path d="M20 18H26M31 18H37M20 27H26M31 27H37M20 36H26M31 36H37" stroke="#ffe9a8" stroke-width="5" stroke-linecap="butt" fill="none"/><path d="M50 37H57M50 46H57" stroke="#ffe9a8" stroke-width="4.5" stroke-linecap="butt" fill="none"/><path d="M23 62V48H33V62" fill="#fff6e6"/><path d="M5 62H68" fill="none"/>`);
  OBJECTS.own = o(`<path d="M14 8H52a5 5 0 0 1 5 5V62H19a5 5 0 0 1 -5 -5Z" fill="#7d6bb5"/><path d="M14 57a5 5 0 0 1 5 -5H57" fill="none"/><path d="M23 9V51" fill="none" stroke-width="2"/><rect x="30" y="18" width="20" height="13" rx="2" fill="#fff6e6" stroke-width="2.4"/><path d="M62 24L68 28L56 48L50 51L50 44Z" fill="#f3c553" stroke-width="2.4"/>`);
  const PAW = `<svg viewBox="0 0 32 30" width="30" height="28"><path d="M16 14C22 14 26 20 25 24C24 28 20 27 16 27C12 27 8 28 7 24C6 20 10 14 16 14Z"/><ellipse cx="5" cy="14" rx="3.4" ry="4.4" transform="rotate(-24 5 14)"/><ellipse cx="12" cy="7" rx="3.6" ry="4.8"/><ellipse cx="20" cy="7" rx="3.6" ry="4.8"/><ellipse cx="27" cy="14" rx="3.4" ry="4.4" transform="rotate(24 27 14)"/></svg>`;

  window.Room = { timeOfDay, view, front, OBJECTS, PAW };
})();
