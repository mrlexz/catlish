/*
 * The boss: a cartoon character posed in code, with the same commands as Cat
 * (place, walkTo, play, loop, stop), and something to say.
 */
(function () {
  const INK = "#3a2b33", SKIN = "#f4bd92", BLUSH = "#ec8f76", KNIT = "#efe6d8", RIB = "#d3c5b0", PATCH = "#b9783f",
    NAVY = "#34466b", DEEP = "#28375a", RED = "#d9434e", PANTS = "#b99b72", HAIR = "#33262b", TEAL = "#12857a";
  const VIEW_W = 360, CENTER = 160, GROUND = 280, STRIDE = 58, CYCLE = 0.52, STANCE = 0.6, UPPER = 33, LOWER = 35;
  const { sin, cos, PI, max, min, exp, abs, hypot, atan2 } = Math;
  const TAU = PI * 2, DEG = 180 / PI;
  const clamp = (v, a = 0, b = 1) => min(b, max(a, v));
  const smooth = (v) => { v = clamp(v); return v * v * (3 - 2 * v); };
  const env = (t, dur, a = 0.25) => smooth(t / a) * smooth((dur - t) / a);

  const TORSO = "M160 148C186 148 204 153 211 170C218 192 217 218 213 238C196 246 124 246 107 238C103 218 102 192 109 170C116 153 134 148 160 148Z";
  const FACE = "M0 -46C38 -46 55 -24 55 4C55 34 32 54 0 54C-32 54 -55 34 -55 4C-55 -24 -38 -46 0 -46Z";
  const BEANIE = "M-55 -20C-60 -62 -38 -96 -2 -97C38 -98 61 -64 56 -20Z";

  const HANDS = `
    <g data-h="fist"><circle r="11.5"/><path d="M-4 -4Q1 -7 5 -3M-5 2Q0 0 5 3" fill="none" stroke-width="2.2"/></g>
    <g data-h="open"><path d="M-10 5C-13 -3 -10 -8 -8 -17C-7 -21 -3 -20 -3 -16L-2 -20C-1 -24 4 -23 4 -19L5 -16C6 -20 11 -18 10 -14L9 -3C15 -8 18 -4 14 1C10 8 6 12 0 12C-5 12 -8 10 -10 5Z"/></g>
    <g data-h="thumb"><path d="M-5 -8C-6 -15 -4 -23 1 -23C6 -22 4 -14 5 -9Z"/><rect x="-11" y="-10" width="22" height="21" rx="8"/><path d="M1 -3H9M1 3H9" fill="none" stroke-width="2.2"/></g>
    <g data-h="point"><path d="M-4 -7L-3 -24C-2 -28 4 -28 4 -24L5 -7Z"/><circle r="11"/></g>
    <g data-h="mug"><path d="M12 -13C24 -14 24 6 12 5" fill="none" stroke-width="7"/><path d="M12 -13C24 -14 24 6 12 5" fill="none" stroke="#fff" stroke-width="2.5"/><path d="M-13 -20H13V9A5 5 0 0 1 8 14H-8A5 5 0 0 1 -13 9Z" fill="#fff"/><path d="M-13 -10H13V-3H-13Z" fill="${TEAL}" stroke="none"/><path d="M-13 -20H13V9A5 5 0 0 1 8 14H-8A5 5 0 0 1 -13 9Z" fill="none"/><ellipse cx="-7" cy="1" rx="8" ry="10"/></g>`;
  const arm = (id) => `<g data-p="${id}">
      <path data-p="${id}LowInk" stroke="${INK}" stroke-width="25"/><path data-p="${id}UpInk" stroke="${INK}" stroke-width="33"/>
      <path data-p="${id}Low" stroke="${SKIN}" stroke-width="18"/>
      ${id === "aL" ? `<g data-p="watch"><rect x="-5" y="-11" width="10" height="22" fill="${INK}"/><circle r="8" fill="#fff" stroke="${INK}" stroke-width="3"/><path d="M0 -4V0H3" fill="none" stroke="${INK}" stroke-width="2"/></g>` : ""}
      <path data-p="${id}Up" stroke="${NAVY}" stroke-width="26"/>
      <g data-p="${id}Cuff" stroke-linecap="butt"><path d="M0 -13V13" stroke="#fff" stroke-width="3"/><path d="M3.2 -13V13" stroke="${RED}" stroke-width="3.4"/><path d="M6.4 -15.5V15.5" stroke="${INK}" stroke-width="3.6"/></g>
      <g data-p="${id}Hand" fill="${SKIN}" stroke="${INK}" stroke-width="3.4" stroke-linejoin="round" stroke-linecap="round">${HANDS}</g></g>`;
  const leg = (id) => `<path data-p="${id}Ink" stroke="${INK}" stroke-width="34"/><path data-p="${id}" stroke="${PANTS}" stroke-width="27"/>
      <g data-p="${id}Shoe"><path d="M-15 8C-17 -4 -9 -9 0 -9C9 -9 20 -5 21 8Z" fill="#fff" stroke="${INK}" stroke-width="3.5" stroke-linejoin="round"/><path d="M-15 5H20" stroke="${RED}" stroke-width="3"/></g>`;

  let uid = 0;
  const markup = (n) => `
<svg viewBox="-20 -50 ${VIEW_W} 340" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" style="display:block;width:100%;overflow:visible">
  <defs><clipPath id="bt${n}"><path d="${TORSO}"/></clipPath><clipPath id="bb${n}"><path d="${BEANIE}"/></clipPath><clipPath id="bf${n}"><path d="${FACE}"/></clipPath><clipPath id="bm${n}"><path data-p="mouthClip"/></clipPath></defs>
  <ellipse data-p="shadow" cx="160" cy="283" ry="8" fill="${INK}" opacity=".18"/>
  <g data-p="root">
    <g fill="none" stroke-linecap="round">${leg("lL")}${leg("lR")}</g>
    <g data-p="torso">
      <path d="${TORSO}" fill="${NAVY}" stroke="${INK}" stroke-width="7" style="paint-order:stroke"/>
      <g clip-path="url(#bt${n})"><path d="M100 226Q160 238 220 226V250H100Z" fill="${DEEP}"/><path d="M120 200Q128 214 142 218M200 196Q194 210 184 214" fill="none" stroke="${DEEP}" stroke-width="4" stroke-linecap="round"/></g>
      <g data-p="placket" stroke-linejoin="round">
        <path d="M142 148H178L161 178Z" fill="${SKIN}" stroke="${INK}" stroke-width="3"/>
        <path d="M154 172H168V204H154Z" fill="${DEEP}" stroke="${INK}" stroke-width="2.6"/><circle cx="161" cy="183" r="2.3" fill="#dfe5f1"/><circle cx="161" cy="195" r="2.3" fill="#dfe5f1"/>
        <path d="M134 146L128 162L152 178L161 160Z" fill="${NAVY}" stroke="${INK}" stroke-width="3.2"/><path d="M186 146L194 162L170 178L161 160Z" fill="${NAVY}" stroke="${INK}" stroke-width="3.2"/>
        <path d="M133 161L151 173" stroke="#fff" stroke-width="2.6"/><path d="M189 161L171 173" stroke="#fff" stroke-width="2.6"/><path d="M135 157.5L152 169" stroke="${RED}" stroke-width="2.2"/><path d="M187 157.5L170 169" stroke="${RED}" stroke-width="2.2"/>
      </g>
    </g>
    <g data-p="head">
      <g data-p="ears" fill="${SKIN}" stroke="${INK}" stroke-width="3.5"><ellipse cx="-55" cy="6" rx="9" ry="13"/><ellipse cx="55" cy="6" rx="9" ry="13"/></g>
      <path d="${FACE}" fill="${SKIN}" stroke="${INK}" stroke-width="7" style="paint-order:stroke"/>
      <g clip-path="url(#bf${n})" fill="${HAIR}"><path d="M-60 -30H-44C-45 -14 -47 -4 -51 4H-62Z"/><path d="M60 -30H44C45 -14 47 -4 51 4H62Z"/></g>
      <g data-p="face" stroke-linecap="round" stroke-linejoin="round">
        <g data-p="blush" fill="${BLUSH}"><ellipse cx="-35" cy="19" rx="10" ry="6"/><ellipse cx="35" cy="19" rx="10" ry="6"/></g>
        ${["L", "R"].map((s) => `<g data-p="eye${s}"><g data-p="ball${s}"><ellipse rx="6.6" ry="8" fill="${INK}"/><circle cx="2.2" cy="-3" r="2.6" fill="#fff"/></g>
          <g data-p="lid${s}"><path d="M-12 -26H12V0H-12Z" fill="${SKIN}"/><path d="M-10 0H10" stroke="${INK}" stroke-width="3.6"/></g></g>`).join("")}
        <g data-p="happy" fill="none" stroke="${INK}" stroke-width="4.4"><path d="M-33 5Q-22 -8 -11 5"/><path d="M11 5Q22 -8 33 5"/><path d="M-41 1L-46 -2M-41 6L-47 7M41 1L46 -2M41 6L47 7" stroke-width="2.2" opacity=".55"/></g>
        <g data-p="closed" fill="none" stroke="${INK}" stroke-width="4"><path d="M-32 1Q-22 8 -12 1"/><path d="M12 1Q22 8 32 1"/></g>
        <path data-p="browL" d="M-11 2Q0 -4 11 1" fill="none" stroke="${HAIR}" stroke-width="5.6"/><path data-p="browR" d="M-11 1Q0 -4 11 2" fill="none" stroke="${HAIR}" stroke-width="5.6"/>
        <path d="M-9 14C-13 19 -8 23 -4 21Q0 25 4 21C8 23 13 19 9 14" fill="none" stroke="${INK}" stroke-width="2.8"/>
        <path data-p="mouthIn" fill="#7c2f3b"/><g clip-path="url(#bm${n})"><path data-p="tongue" fill="#ef8f8c"/><path data-p="teeth" fill="#fff"/></g>
        <path data-p="mouth" fill="none" stroke="${INK}" stroke-width="3.4"/>
      </g>
      <g data-p="hat" stroke-linejoin="round">
        <path d="${BEANIE}" fill="${KNIT}" stroke="${INK}" stroke-width="7" style="paint-order:stroke"/>
        <g clip-path="url(#bb${n})" fill="none" stroke="${RIB}" stroke-width="4" stroke-linecap="round"><path d="M-41 -40Q-42 -70 -24 -90M-21 -42Q-22 -70 -10 -94M0 -42V-96M21 -42Q22 -70 12 -94M41 -40Q42 -70 26 -90"/></g>
        <path d="M-61 -27C-62 -41 -56 -45 -46 -47Q0 -56 46 -47C56 -45 62 -41 61 -27C60 -16 54 -15 46 -18Q0 -29 -46 -18C-54 -15 -60 -16 -61 -27Z" fill="${KNIT}" stroke="${INK}" stroke-width="3.6"/>
        <path d="M-49 -40V-24M-36 -43V-27M36 -43V-27M49 -40V-24M-23 -45V-30M23 -45V-30M-10 -46V-31M10 -46V-31" stroke="${RIB}" stroke-width="3.4" stroke-linecap="round"/>
        <g data-p="patch"><ellipse rx="15" ry="11" fill="${PATCH}" stroke="${INK}" stroke-width="3"/><g fill="#6d4022"><path d="M0 -1C4 -1 6 3 5 5C4 7 2 6 0 6C-2 6 -4 7 -5 5C-6 3 -4 -1 0 -1Z"/><circle cx="-6" cy="-1" r="1.8"/><circle cx="-2.4" cy="-5" r="1.9"/><circle cx="2.4" cy="-5" r="1.9"/><circle cx="6" cy="-1" r="1.8"/></g></g>
      </g>
    </g>
    <g fill="none" stroke-linecap="round">${arm("aL")}${arm("aR")}</g>
  </g>
  <g data-p="fx"></g>
</svg>`;

  /* lx/rx, ly/ry: hands. b*: brow height, a*: brow angle (positive = angry). lid: 0 open, 1 shut.
     mw, mc, mo: mouth width, smile, opening. ms: mouth skew. */
  const REST = {
    hx: 160, hy: 96, hr: 0, fx: 0, fy: 0, turn: 0, bL: 0, bR: 0, aL: 0, aR: 0, lid: 0, eye: 1, px: 0, py: 0,
    mw: 17, mc: 9, mo: 0, ms: 0, lx: 101, ly: 237, rx: 219, ry: 237, hl: 0, hrr: 0, jump: 0, sq: 1, blush: 0.5, tap: 0, lean: 0,
  };
  const GRIN = { mw: 24, mc: 13, mo: 0.75, blush: 0.9 };
  const mix = (p, to, e) => { for (const k in to) p[k] += (to[k] - p[k]) * e; };

  /* Each action writes targets into p for time t and returns [eyes, left hand, right hand]. */
  const ACTIONS = {
    walk: { dur: 3, fn(t, p) {
      const w = (t / CYCLE) * TAU, s = sin(w);
      mix(p, { turn: 1, fx: 15, hr: 1.5 * s, hy: 96 + 2.5 * sin(2 * w), lx: 128 - 26 * s, ly: 226 - 6 * abs(s), rx: 196 + 26 * s, ry: 226 - 6 * abs(s), lean: 3 }, 1);
      return ["open", "fist", "fist"];
    } },
    idle: { dur: 3, fn(t, p) { p.hr = 1.4 * sin(t * 1.2); p.fx = 3 * sin(t * 0.7); return ["open", "fist", "fist"]; } },
    wave: { dur: 2.4, fn(t, p, d) {
      const e = env(t, d, 0.3);
      mix(p, { ...GRIN, rx: 240 + 9 * sin(t * 14), ry: 112, hrr: 14 * sin(t * 14), hr: 5, bL: -5, bR: -5 }, e);
      return [e > 0.5 ? "happy" : "open", "fist", e > 0.3 ? "open" : "fist"];
    } },
    stern: { dur: 3.4, fn(t, p, d) {
      const e = env(t, d, 0.3);
      mix(p, { lx: 190, ly: 196, rx: 131, ry: 200, hl: 90, hrr: -90, aL: 21, aR: 21, bL: 5, bR: 5, lid: 0.42, mw: 14, mc: -8, hy: 101, fy: 3, blush: 0.15, tap: 1, hr: -2 + 1.5 * sin(t * 1.5) }, e);
      return ["open", "fist", "fist"];
    } },
    doubt: { dur: 3.2, fn(t, p, d) {
      const e = env(t, d, 0.35);
      mix(p, { rx: 184, ry: 152, hrr: -28, lx: 178, ly: 206, hl: 90, bL: -14, aL: -10, bR: 5, aR: 14, lid: 0.3, px: -4 + 2 * sin(t * 1.4), mw: 11, mc: -2, ms: 5, hr: 9, hx: 163, blush: 0.3 }, e);
      return ["open", "fist", e > 0.4 ? "point" : "fist"];
    } },
    proud: { dur: 3, fx: "star", fn(t, p, d) {
      const e = env(t, d, 0.3), n = 0.5 - 0.5 * cos(t * TAU / 0.9);
      mix(p, { ...GRIN, lx: 116, ly: 214, rx: 204, ry: 214, hl: 60, hrr: -60, hy: 91 + 4 * n, fy: -3, bL: -6, bR: -6, sq: 1.03 }, e);
      return [e > 0.4 ? "happy" : "open", "fist", "fist"];
    } },
    celebrate: { dur: 2, fx: "star", fn(t, p, d) {
      const e = env(t, d, 0.2), u = (t % 0.62) / 0.62, on = t < 1.86, air = on ? sin(PI * clamp((u - 0.18) / 0.64)) : 0;
      mix(p, { ...GRIN, mo: 1, lx: 88 + 5 * sin(t * 18), ly: 116, rx: 232 - 5 * sin(t * 18), ry: 116, bL: -7, bR: -7 }, e);
      p.jump = 34 * air; p.sq = on && (u < 0.18 || u > 0.86) ? 0.92 : 1 + 0.04 * air;
      return [e > 0.4 ? "happy" : "open", "fist", "fist"];
    } },
    thumb: { dur: 2.2, fn(t, p, d) {
      const e = env(t, d, 0.25), push = 5 * exp(-4 * max(0, t - 0.25)) * sin(t * 22);
      mix(p, { ...GRIN, mo: 0.6, rx: 226, ry: 160 - push, hr: 5, bR: -7, bL: -3 }, e);
      return [e > 0.4 ? "happy" : "open", "fist", e > 0.3 ? "thumb" : "fist"];
    } },
    encourage: { dur: 2.4, fn(t, p, d) {
      const e = env(t, d, 0.25), n = 0.5 - 0.5 * cos(t * TAU / 0.6);
      mix(p, { rx: 218, ry: 158 - 12 * n, hy: 96 + 5 * n, bL: -5, bR: -5, aL: -9, aR: -9, mw: 18, mc: 10, blush: 0.7 }, e);
      return ["open", "fist", "fist"];
    } },
    watch: { dur: 3, fn(t, p, d) {
      const e = env(t, d, 0.35), k = abs(sin(t * 7));
      mix(p, { lx: 158, ly: 188, hl: 90, rx: 182, ry: 170 + 7 * k, hrr: -140, hr: -7, fy: 6, fx: -3, px: -1, py: 3, bL: -9, bR: -3, aR: 8, lid: 0.3, mw: 12, mc: -4, tap: 1 }, e);
      return ["open", "fist", e > 0.4 ? "point" : "fist"];
    } },
    coffee: { dur: 3.2, fn(t, p, d) {
      const e = env(t, d, 0.3), s = env(t - 0.7, d - 1.4, 0.35);
      mix(p, { rx: 206, ry: 186, mw: 13 }, e); mix(p, { rx: 172, ry: 141, hrr: -22, hr: -5, hy: 93 }, s);
      return [s > 0.6 ? "closed" : "open", "fist", e > 0.2 ? "mug" : "fist"];
    } },
    speak: { dur: 1.7, fn(t, p, d) {
      const e = env(t, d, 0.15);
      mix(p, { mo: 0.35 + 0.3 * sin(t * 19), mw: 16, mc: 8, rx: 224 + 6 * sin(t * 6), ry: 176, bL: -5, bR: -5, hr: 3 * sin(t * 5) }, e);
      return ["open", "fist", e > 0.4 ? "open" : "fist"];
    } },
    sigh: { dur: 2.8, fn(t, p, d) {
      const e = env(t, d, 0.5), out = env(t - 0.9, 1.3, 0.3);
      mix(p, { hy: 96 - 4 * (1 - out) + 7 * out, sq: 1.02 - 0.05 * out, aL: -14, aR: -14, bL: -2, bR: -2, mw: 9 - 3 * out, mc: -4, mo: 0.35 * out, hr: -4, lx: 104, rx: 216, blush: 0.2 }, e);
      return [e > 0.6 ? "closed" : "open", "fist", "fist"];
    } },
  };
  const FAST = new Set(["jump", "sq", "mo", "lx", "ly", "rx", "ry"]);

  class Boss {
    constructor(el, { width = 260, timeScale = 1 } = {}) {
      this.el = el; this.timeScale = timeScale; this.x = 0; this.clock = 0; this.t = 0;
      el.innerHTML = markup(++uid);
      this.r = {};
      el.querySelectorAll("[data-p]").forEach((n) => (this.r[n.dataset.p] = n));
      this.p = { ...REST }; this.look = ["open", "fist", "fist"]; this.blinkAt = 1.5;
      this.fxAt = 0; this.name = "idle"; this.job = null; this.raf = 0;
      this.setWidth(width);
      this.frame = this.frame.bind(this);
      this.render();
    }
    get scale() { return this.width / VIEW_W; }
    setWidth(w) { this.width = w; this.el.style.width = w + "px"; this.place(this.x); }
    place(x) { this.x = x; this.el.style.transform = `translate3d(${x - (CENTER + 20) * this.scale}px,0,0)`; }
    begin(name, job) {
      if (!ACTIONS[name]) throw new Error(`Unknown boss action: ${name}`);
      this.settle(false);
      this.name = name; this.t = 0; this.fxAt = 0.3; this.job = job;
      if (!this.raf) { this.last = performance.now(); this.raf = requestAnimationFrame(this.frame); }
    }
    settle(ok) { const j = this.job; this.job = null; if (j && j.done) j.done(ok); }
    play(name, { dur } = {}) { return new Promise((done) => this.begin(name, { done, dur: dur || ACTIONS[name].dur })); }
    loop(name) { this.begin(name, null); }
    walkTo(x) { return new Promise((done) => this.begin("walk", { done, to: max(x, this.x) })); }
    stop() { cancelAnimationFrame(this.raf); this.raf = 0; this.settle(false); this.r.fx.replaceChildren(); }
    frame(now) {
      const dt = min(0.05, (now - this.last) / 1000) * this.timeScale;
      this.last = now; this.raf = requestAnimationFrame(this.frame); this.tick(dt);
    }
    tick(dt) {
      this.clock += dt; this.t += dt;
      const a = ACTIONS[this.name], job = this.job, dur = (job && job.dur) || a.dur, target = { ...REST };
      this.look = a.fn(this.t, target, job ? dur : Infinity);
      if (this.clock > this.blinkAt) {
        const b = (this.clock - this.blinkAt) / 0.17;
        if (b < 1) target.eye *= abs(1 - 2 * b); else this.blinkAt = this.clock + 1.8 + Math.random() * 2.8;
      }
      for (const k in target) this.p[k] += (target[k] - this.p[k]) * (1 - exp(-(k === "eye" ? 60 : FAST.has(k) ? 20 : 12) * dt));
      if (a.fx && this.t > this.fxAt && (!job || this.t < dur - 0.4)) { this.fxAt = this.t + 0.3; this.emit(); }
      if (job && job.to !== undefined) {
        this.place(min(job.to, this.x + (STRIDE / (STANCE * CYCLE)) * this.scale * dt));
        if (this.x >= job.to) this.settle(true);
      } else if (job && this.t >= dur) this.settle(true);
      this.render();
    }
    emit() {
      const n = document.createElementNS("http://www.w3.org/2000/svg", "path"), side = Math.random() < 0.5 ? -1 : 1;
      const x = 160 + side * (84 + Math.random() * 34), y = 60 + Math.random() * 60;
      n.setAttribute("d", "M0 -11L3.4 -3.6L11 -2.8L5.2 2.6L7 10.4L0 6.2L-7 10.4L-5.2 2.6L-11 -2.8L-3.4 -3.6Z");
      for (const [k, v] of Object.entries({ fill: "#ffcf4a", stroke: INK, "stroke-width": 5, "paint-order": "stroke", "stroke-linejoin": "round" })) n.setAttribute(k, v);
      this.r.fx.append(n);
      const at = (dy, s, r) => `translate(${x + side * -dy * 0.15}px,${y + dy}px) scale(${s}) rotate(${r}deg)`;
      n.animate([{ transform: at(0, 0.2, 0), opacity: 0 }, { transform: at(-16, 1, 20), opacity: 1, offset: 0.3 }, { transform: at(-58, 0.9, 60), opacity: 0 }],
        { duration: 1100 / this.timeScale, easing: "ease-out" }).finished.then(() => n.remove(), () => n.remove());
    }

    set(name, attrs) { const n = this.r[name]; for (const k in attrs) n.setAttribute(k, attrs[k]); }
    show(name, on) { this.r[name].style.display = on ? "" : "none"; }
    /** Two-bone arm from the shoulder to the hand; the elbow points outwards and down. */
    arm(id, dir, sx, x, y, rot, hand) {
      const sy = 172, reach = UPPER + LOWER - 1;
      let dx = x - sx, dy = y - sy, dist = max(12, hypot(dx, dy));
      if (dist > reach) { dx *= reach / dist; dy *= reach / dist; dist = reach; }
      const hx = sx + dx, hy = sy + dy, k = (UPPER * UPPER - LOWER * LOWER + dist * dist) / (2 * dist), h = Math.sqrt(max(0, UPPER * UPPER - k * k));
      const ex = sx + (dx * k) / dist - (dir * h * dy) / dist * -1, ey = sy + (dy * k) / dist + (dir * h * dx) / dist * -1;
      // Of the two possible elbows, take the one further out from the body
      const ox = sx + (dx * k) / dist + (dir * h * dy) / dist * -1, oy = sy + (dy * k) / dist - (dir * h * dx) / dist * -1;
      const [bx, by] = dir * ex + ey * 0.35 > dir * ox + oy * 0.35 ? [ex, ey] : [ox, oy];
      const f = (n) => n.toFixed(1), cx = sx + (bx - sx) * 0.6, cy = sy + (by - sy) * 0.6;
      const up = `M${f(sx)} ${f(sy)}L${f(cx)} ${f(cy)}`, low = `M${f(cx)} ${f(cy)}L${f(bx)} ${f(by)}L${f(hx)} ${f(hy)}`;
      this.set(id + "Up", { d: up }); this.set(id + "UpInk", { d: up }); this.set(id + "Low", { d: low, "stroke-linejoin": "round" }); this.set(id + "LowInk", { d: low, "stroke-linejoin": "round" });
      const ua = atan2(by - sy, bx - sx), la = atan2(hy - by, hx - bx);
      this.set(id + "Cuff", { transform: `translate(${f(cx + 6 * cos(ua))} ${f(cy + 6 * sin(ua))}) rotate(${f(ua * DEG)})` });
      if (id === "aL") this.set("watch", { transform: `translate(${f(hx - 15 * cos(la))} ${f(hy - 15 * sin(la))}) rotate(${f(la * DEG)})` });
      this.set(id + "Hand", { transform: `translate(${f(hx)} ${f(hy)}) rotate(${f(rot)}) scale(${dir} 1)` });
      for (const n of this.r[id + "Hand"].children) n.style.display = n.dataset.h === hand ? "" : "none";
    }
    render() {
      const p = this.p, c = this.clock, walking = this.name === "walk", w = this.t / CYCLE;
      const sq = p.sq * (1 + 0.006 * sin(c * 2.2)), [eyes, handL, handR] = this.look;
      this.set("root", { transform: `translate(160 ${(GROUND - p.jump).toFixed(2)}) rotate(${p.lean.toFixed(2)}) scale(${(2 - sq).toFixed(4)} ${sq.toFixed(4)}) translate(-160 -${GROUND})` });
      this.set("shadow", { rx: 66 - p.jump * 0.6, opacity: 0.18 - p.jump * 0.0015 });
      const foot = (id, hip, offset, tap) => {
        let fx = 0, fy = 0, rot = tap;
        if (walking) {
          const u = (w + offset) % 1;
          if (u < STANCE) fx = STRIDE / 2 - (STRIDE * u) / STANCE;
          else { const q = (u - STANCE) / (1 - STANCE); fx = -STRIDE / 2 + STRIDE * smooth(q); fy = -14 * sin(PI * q); rot = 20 * sin(TAU * q); }
        }
        const x = hip + fx, d = `M${hip} 236L${x.toFixed(1)} ${(262 + fy).toFixed(1)}`, dir = id === "lL" ? -1 + 2 * p.turn : 1;
        this.set(id, { d }); this.set(id + "Ink", { d });
        this.set(id + "Shoe", { transform: `translate(${(x + 3 * dir).toFixed(1)} ${(272 + fy).toFixed(1)}) scale(${(abs(dir) < 0.3 ? 0.3 * (dir < 0 ? -1 : 1) : dir).toFixed(2)} 1) rotate(${rot.toFixed(1)})` });
      };
      foot("lL", 141, 0.5, 0); foot("lR", 179, 0, p.tap * -16 * max(0, sin(c * 11)));
      this.set("torso", { transform: `translate(160 0) scale(${(1 - 0.1 * p.turn).toFixed(3)} 1) translate(-160 0)` });
      this.set("placket", { transform: `translate(${(12 * p.turn).toFixed(1)} 0)` });
      const sx = 46 - 7 * p.turn;
      this.arm("aL", -1, 160 - sx, p.lx, p.ly, p.hl, handL); this.arm("aR", 1, 160 + sx, p.rx, p.ry, p.hrr, handR);

      this.set("head", { transform: `translate(${p.hx.toFixed(2)} ${p.hy.toFixed(2)}) rotate(${p.hr.toFixed(2)})` });
      this.set("face", { transform: `translate(${p.fx.toFixed(2)} ${p.fy.toFixed(2)})` });
      this.set("ears", { transform: `translate(${(-p.fx * 0.35).toFixed(2)} 0)` });
      this.set("patch", { transform: `translate(${(-27 + p.fx).toFixed(2)} -36) rotate(-9)` });
      this.set("blush", { opacity: p.blush.toFixed(2), transform: `translate(${(-p.fx * 0.55).toFixed(1)} 0)` });
      for (const [s, dir] of [["L", -1], ["R", 1]]) {
        this.show("eye" + s, eyes === "open");
        this.set("eye" + s, { transform: `translate(${22 * dir} 3)` });
        this.set("ball" + s, { transform: `translate(${p.px.toFixed(1)} ${p.py.toFixed(1)}) scale(1 ${max(0.08, p.eye).toFixed(3)})` });
        this.set("lid" + s, { transform: `translate(0 ${(-9 + 16 * p.lid).toFixed(1)}) rotate(${(-dir * p["a" + s] * 0.45).toFixed(1)})` });
        this.set("brow" + s, { transform: `translate(${22 * dir} ${(-13 + p["b" + s]).toFixed(1)}) rotate(${(-dir * p["a" + s]).toFixed(1)})` });
      }
      this.show("happy", eyes === "happy"); this.show("closed", eyes === "closed");
      const { mw, mc, mo, ms } = p, y = 32, n = (v) => v.toFixed(1), drop = max(0, mo) * 26, yl = y + ms * 0.5, yr = y - ms;
      const top = `M${n(-mw)} ${n(yl)}Q0 ${n(y + mc)} ${n(mw)} ${n(yr)}`, shape = `${top}Q0 ${n(y + mc + drop)} ${n(-mw)} ${n(yl)}Z`, open = mo > 0.08;
      this.set("mouth", { d: open ? shape : top }); this.show("mouthIn", open); this.show("teeth", open); this.show("tongue", open);
      if (open) {
        this.set("mouthIn", { d: shape }); this.set("mouthClip", { d: shape });
        this.set("teeth", { d: `${top}Q0 ${n(y + mc + 9)} ${n(-mw)} ${n(yl)}Z` });
        this.set("tongue", { d: `M-12 ${n(y + mc * 0.5 + drop * 0.62)}Q0 ${n(y + mc * 0.5 + drop * 0.2)} 12 ${n(y + mc * 0.5 + drop * 0.62)}V80H-12Z` });
      }
    }
  }
  /* What the boss says, by situation: [gentle, normal, stern]. */
  const LINES = {
    hello: [["Chào em! Rảnh một phút không?", "Có từ này hay lắm nè."], ["Em có một phút không? Học một từ nhé.", "Tạm dừng chút, học từ mới nào."], ["Dừng tay một phút. Học từ mới.", "Từ mới đây. Tập trung."]],
    review: [["Mình ôn lại từ này chút nha.", "Từ này quen không em?"], ["Kiểm tra nhanh: từ này nghĩa là gì?", "Ôn lại nào. Còn nhớ không?"], ["Kiểm tra bài cũ.", "Từ này học rồi. Nghĩa là gì?"]],
    welcome: [["Chào em! Mình bắt đầu ở cấp nào?"], ["Chào em. Bắt đầu ở cấp nào đây?"], ["Chọn cấp độ đi. Mình bắt đầu ngay."]],
    yes: [["Giỏi quá! Biết ngay là em làm được.", "Chuẩn luôn!"], ["Tốt! Cứ thế phát huy.", "Chính xác."], ["Được. Ghi nhận.", "Đúng. Đừng tự mãn."]],
    no: [["Không sao, lát mình ôn lại nhé."], ["Chưa nhớ thì học lại, có gì đâu."], ["Hai tiếng nữa tôi hỏi lại."]],
    forgot: [["Quên chút thôi, lát ôn lại là nhớ."], ["Từ này học rồi mà? Lát ôn lại nhé."], ["Từ này học rồi mà? Lát tôi kiểm tra lại."]],
    later: [["Để sau hả? Ừ, nhớ nha."], ["Để sau là mấy giờ?"], ["“Để sau”. Câu này tôi nghe nhiều rồi."]],
    tired: [["Em bận hả? Lát tôi quay lại."], ["Thôi, lát tôi quay lại."], ["Không trả lời luôn. Được."]],
    home: [["Vào học chút hả em? Giỏi!"], ["Vào học hả? Tốt."], ["Vào học rồi à. Bắt đầu đi."]],
    streak: [["{n} ngày liền luôn! Tự hào ghê."], ["{n} ngày liên tiếp. Đáng khen!"], ["{n} ngày. Không tệ."]],
    absent: [["Mấy hôm nay hơi lơ là rồi đó."], ["Tuần này chưa thấy học từ nào nha."], ["Báo cáo từ vựng tuần này đâu?"]],
  };
  Boss.line = (kind, mood, n) => { const list = LINES[kind][mood] || LINES[kind][1]; return list[Math.floor(Math.random() * list.length)].replace("{n}", n); };
  Boss.lesson = { fidgets: ["coffee", "watch", "stern", "idle"], tired: "sigh", yes: ["celebrate", "thumb"], no: ["encourage"], later: ["doubt"] };
  Boss.actions = Object.keys(ACTIONS);
  window.Boss = Boss;
})();
