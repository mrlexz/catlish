/*
 * Catlish cat: an SVG puppet posed in code, no image files or libraries.
 *
 *   const cat = new Cat(element, { width: 260 });
 *   await cat.walkTo(500);      // x of the cat's centre, in px of the parent
 *   await cat.play("wave");     // resolves true, or false if interrupted
 *   cat.loop("idle");           // runs until the next command
 *   cat.stop();                 // no more frames: zero CPU
 */
(function () {
  const INK = "#3a2b33", WHITE = "#fffaf4", SHADE = "#eadccf", ORANGE = "#f0923c",
    PINK = "#f3a3a0", TEAL = "#12857a", BELL = "#ffcf4a";
  const VIEW_W = 360, CENTER = 160, GROUND = 280;
  const STRIDE = 68, CYCLE = 0.6, STANCE = 0.6;
  const { sin, cos, PI, max, min, exp, abs } = Math;
  const TAU = PI * 2;
  const clamp = (v, a = 0, b = 1) => min(b, max(a, v));
  const smooth = (v) => { v = clamp(v); return v * v * (3 - 2 * v); };
  // 0 -> 1 -> 0 envelope with eased ends
  const env = (t, dur, a = 0.25) => smooth(t / a) * smooth((dur - t) / a);

  let uid = 0;

  const leg = (id, part, fill = WHITE, w = 21) => part === "ink"
    ? `<path data-p="${id}Ink" pathLength="100" fill="none" stroke="${INK}" stroke-width="${w + 7}" stroke-linecap="round" stroke-dasharray="72 100" stroke-dashoffset="-28"/>
       <ellipse data-p="${id}PawInk" rx="17" ry="13.5" fill="${INK}"/>`
    : `<path data-p="${id}" fill="none" stroke="${fill}" stroke-width="${w}" stroke-linecap="round"/>
       <ellipse data-p="${id}Paw" rx="13.5" ry="10" fill="${fill}"/>`;

  const arm = (id) => `<g data-p="${id}G">${leg(id, "ink", WHITE, 20)}${leg(id, "fill", WHITE, 20)}
    <g data-p="${id}Pads" fill="${PINK}"><ellipse cy="2.5" rx="5" ry="4"/><circle cx="-6.5" cy="-3" r="2.2"/><circle cy="-5.5" r="2.2"/><circle cx="6.5" cy="-3" r="2.2"/></g></g>`;

  const SIDE_BODY = "M88 200C82 158 118 146 150 150C188 152 226 148 230 184C232 224 200 234 156 234C108 236 92 230 88 200Z";
  const SIT_BODY = "M160 140C196 140 206 172 214 208C224 250 214 280 160 280C106 280 96 250 106 208C114 172 124 140 160 140Z";
  const HEAD = "M0 -46C38 -46 62 -26 62 4C62 34 36 48 0 48C-36 48 -62 34 -62 4C-62 -26 -38 -46 0 -46Z";

  const markup = (n) => `
<svg viewBox="-20 -40 ${VIEW_W} 330" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" style="display:block;width:100%;overflow:visible">
  <defs>
    <clipPath id="cs${n}"><path d="${SIDE_BODY}"/></clipPath>
    <clipPath id="ct${n}"><path d="${SIT_BODY}"/></clipPath>
    <clipPath id="ch${n}"><path d="${HEAD}"/></clipPath>
  </defs>
  <ellipse data-p="shadow" cx="160" cy="282" rx="88" ry="8" fill="${INK}" opacity=".18"/>
  <g data-p="root">
    <g data-p="tail" fill="none" stroke-linecap="round">
      <path data-p="tail1" stroke="${INK}" stroke-width="24"/>
      <path data-p="tail2" stroke="${WHITE}" stroke-width="17"/>
      <path data-p="tail3" stroke="${ORANGE}" stroke-width="17" pathLength="100" stroke-dasharray="45 100" stroke-dashoffset="-55"/>
    </g>
    <g data-p="side">
      ${leg("hf", "ink")}${leg("ff", "ink")}${leg("hf", "fill", SHADE)}${leg("ff", "fill", SHADE)}
      ${leg("hn", "ink")}${leg("fn", "ink")}
      <path d="${SIDE_BODY}" fill="${WHITE}" stroke="${INK}" stroke-width="7" style="paint-order:stroke"/>
      <g clip-path="url(#cs${n})"><ellipse cx="102" cy="162" rx="34" ry="28" fill="${INK}"/><ellipse cx="164" cy="150" rx="36" ry="23" fill="${ORANGE}"/></g>
      ${leg("hn", "fill")}${leg("fn", "fill")}
    </g>
    <g data-p="sit">
      <g stroke="${INK}" stroke-width="3.5" fill="${WHITE}"><ellipse cx="104" cy="271" rx="21" ry="11"/><ellipse cx="216" cy="271" rx="21" ry="11"/></g>
      <path d="${SIT_BODY}" fill="${WHITE}" stroke="${INK}" stroke-width="7" style="paint-order:stroke"/>
      <g clip-path="url(#ct${n})"><ellipse cx="106" cy="226" rx="25" ry="34" fill="${ORANGE}"/><ellipse cx="216" cy="240" rx="22" ry="32" fill="${INK}"/></g>
    </g>
    <g data-p="head">
      <g data-p="collar"><path d="M-35 41C-20 57 20 57 35 41" fill="none" stroke="${INK}" stroke-width="16" stroke-linecap="round"/><path d="M-35 41C-20 57 20 57 35 41" fill="none" stroke="${TEAL}" stroke-width="9" stroke-linecap="round"/>
        <g data-p="bell"><circle cy="9" r="9" fill="${BELL}" stroke="${INK}" stroke-width="3.5"/><path d="M0 9V16" stroke="${INK}" stroke-width="3" stroke-linecap="round"/></g></g>
      <g stroke-linejoin="round">
        <g data-p="earL"><path d="M-22 6C-26 -26 -20 -40 -14 -42C-6 -42 18 -20 24 -4Z" fill="${ORANGE}" stroke="${INK}" stroke-width="3.5"/><path d="M-12 -4C-14 -20 -12 -28 -10 -29C-5 -28 6 -16 10 -8Z" fill="${PINK}"/></g>
        <g data-p="earR"><path d="M22 6C26 -26 20 -40 14 -42C6 -42 -18 -20 -24 -4Z" fill="${INK}" stroke="${INK}" stroke-width="3.5"/><path d="M12 -4C14 -20 12 -28 10 -29C5 -28 -6 -16 -10 -8Z" fill="${PINK}"/></g>
      </g>
      <path d="${HEAD}" fill="${WHITE}" stroke="${INK}" stroke-width="7" style="paint-order:stroke"/>
      <g clip-path="url(#ch${n})"><path d="M-70 -50H-8C-6 -24 -18 -14 -36 -13C-50 -12 -58 -4 -70 -2Z" fill="${ORANGE}"/><path d="M14 -50H70V0C58 -8 48 -12 38 -14C20 -18 12 -30 14 -50Z" fill="${INK}"/></g>
      <g data-p="face">
        <ellipse cx="-39" cy="21" rx="9" ry="5.5" fill="${PINK}" opacity=".65"/><ellipse cx="39" cy="21" rx="9" ry="5.5" fill="${PINK}" opacity=".65"/>
        <g data-p="eyeL"><ellipse rx="8" ry="10.5" fill="${INK}"/><circle cx="2.6" cy="-4" r="3.2" fill="#fff"/><circle cx="-3" cy="4" r="1.5" fill="#fff"/></g>
        <g data-p="eyeR"><ellipse rx="8" ry="10.5" fill="${INK}"/><circle cx="2.6" cy="-4" r="3.2" fill="#fff"/><circle cx="-3" cy="4" r="1.5" fill="#fff"/></g>
        <g data-p="happy" fill="none" stroke="${INK}" stroke-width="4" stroke-linecap="round"><path d="M-33 9Q-24 -3 -15 9"/><path d="M15 9Q24 -3 33 9"/></g>
        <g data-p="sleep" fill="none" stroke="${INK}" stroke-width="4" stroke-linecap="round"><path d="M-33 5Q-24 13 -15 5"/><path d="M15 5Q24 13 33 5"/></g>
        <g data-p="open"><ellipse cy="30" rx="10" ry="11" fill="#7c2f3b"/><ellipse cy="36" rx="6.5" ry="4.5" fill="${PINK}"/></g>
        <path data-p="tongue" d="M-5 25V32A5 5 0 0 0 5 32V25Z" fill="${PINK}" stroke="${INK}" stroke-width="2"/>
        <path data-p="mouth" d="M-10 23Q-5 30 0 23Q5 30 10 23" fill="none" stroke="${INK}" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/>
        <path d="M-5 15H5Q4 21 0 22Q-4 21 -5 15Z" fill="${PINK}" stroke="${INK}" stroke-width="2.5" stroke-linejoin="round"/>
        <g fill="none" stroke="${INK}" stroke-width="2.4" stroke-linecap="round">
          <g data-p="whL"><path d="M0 -4Q-18 -9 -35 -9"/><path d="M0 2Q-18 1 -37 4"/><path d="M0 8Q-16 11 -32 17"/></g>
          <g data-p="whR"><path d="M0 -4Q18 -9 35 -9"/><path d="M0 2Q18 1 37 4"/><path d="M0 8Q16 11 32 17"/></g>
        </g>
      </g>
    </g>
    <g data-p="arms">${arm("aL")}${arm("aR")}</g>
  </g>
  <g data-p="fx"></g>
</svg>`;

  const SIT = {
    hx: 160, hy: 122, hr: 0, lx: 0, ly: 0, eL: 0, eR: 0, eye: 1, mo: 0, to: 0, wL: 0, wR: 0,
    lpx: 143, lpy: 268, rpx: 177, rpy: 268, padL: 0, padR: 0, jump: 0, sq: 1, tail: 1,
  };
  const SIDE = { ...SIT, hx: 234, hy: 128, lx: 13, ly: 1 };

  /* Each action writes target values into p for time t. `face` picks the eyes. */
  const ACTIONS = {
    walk: { pose: "side", dur: 3, fn(t, p) {
      const w = (t / CYCLE) * TAU;
      p.hy += 2.5 * sin(2 * w); p.hr = 2 * sin(w);
      p.eL = -5 * abs(sin(w)); p.eR = 5 * abs(sin(w)); p.wL = p.wR = 4 * sin(2 * w);
    } },
    idle: { pose: "sit", dur: 3, fn(t, p) { p.hr = 1.5 * sin(t * 1.3); p.lx = 3 * sin(t * 0.7); } },
    wave: { pose: "sit", dur: 2.3, fn(t, p, d) {
      const e = env(t, d, 0.3);
      p.lpx += e * (-70 + 15 * sin(t * 15)); p.lpy += e * -152; p.padL = e;
      p.hr = 6 * e; p.hx += 5 * e; p.eR = 6 * e; p.mo = 0.55 * e;
      return t > 0.25 && t < d - 0.35 ? "happy" : "open";
    } },
    whiskers: { pose: "sit", dur: 3.6, fn(t, p, d) {
      const right = t < d / 2, u = right ? t : t - d / 2, e = env(u, d / 2, 0.28);
      const s = 0.5 - 0.5 * cos(u * TAU / 0.75);           // cheek -> whisker tip
      const x = 24 + 38 * s, y = 20 - 6 * s;
      if (right) { p.rpx += e * (160 + x - 177); p.rpy += e * (122 + y - 268); p.wR = e * (-20 + 32 * s); p.eR = 9 * e * s; }
      else { p.lpx += e * (160 - x - 143); p.lpy += e * (122 + y - 268); p.wL = e * (20 - 32 * s); p.eL = -9 * e * s; }
      p.hr = (right ? 7 : -7) * e; p.lx = (right ? 4 : -4) * e;
      return e > 0.6 ? "happy" : "open";
    } },
    lick: { pose: "sit", dur: 2.8, fn(t, p, d) {
      const e = env(t, d, 0.35), s = 0.5 - 0.5 * cos(t * TAU / 0.6);
      p.lpx += e * -6; p.lpy += e * (-76 - 9 * s); p.hy += e * (5 + 3 * s); p.hr = -7 * e;
      p.ly = 3 * e; p.to = e * s; p.lx = -4 * e;
      return e > 0.6 ? "sleep" : "open";
    } },
    tilt: { pose: "sit", dur: 2, fn(t, p, d) {
      const e = env(t, d, 0.3); p.hr = 15 * e; p.hx += 5 * e; p.eL = -8 * e; p.eR = -5 * e; p.lx = 3 * e;
    } },
    yawn: { pose: "sit", dur: 2.4, fn(t, p, d) {
      const e = env(t, d, 0.6); p.mo = 1.25 * e; p.hy -= 7 * e; p.ly = -5 * e; p.hr = -5 * e;
      p.eL = -16 * e; p.eR = 16 * e; p.wL = 13 * e; p.wR = -13 * e;
      return e > 0.5 ? "sleep" : "open";
    } },
    speak: { pose: "sit", dur: 1.5, fn(t, p, d) {
      const e = env(t, d, 0.15); p.eL = 9 * e; p.eR = -9 * e; p.hy -= 3 * e; p.hr = 3 * e * sin(t * 5);
      p.mo = e * (0.35 + 0.35 * sin(t * 19)) + e * 0.1;
    } },
    celebrate: { pose: "sit", dur: 2, fx: "heart", fn(t, p, d) {
      const e = env(t, d, 0.2), u = (t % 0.62) / 0.62, on = t < 1.86;
      const air = on ? sin(PI * clamp((u - 0.18) / 0.64)) : 0;
      p.jump = 46 * air; p.sq = on && (u < 0.18 || u > 0.86) ? 0.88 : 1 + 0.06 * air;
      p.lpx += e * (-55 + 6 * sin(t * 18)); p.rpx += e * (55 - 6 * sin(t * 18)); p.lpy -= 128 * e; p.rpy -= 128 * e;
      p.padL = p.padR = e; p.mo = 0.8 * e; p.eL = 6 * e; p.eR = -6 * e;
      return e > 0.4 ? "happy" : "open";
    } },
    encourage: { pose: "sit", dur: 2.2, fn(t, p, d) {
      const e = env(t, d, 0.25), n = 0.5 - 0.5 * cos(t * TAU / 0.6);
      p.hy += 7 * e * n; p.ly = 4 * e * n; p.rpx += 38 * e; p.rpy -= e * (92 + 16 * n); p.mo = 0.35 * e;
    } },
    sleep: { pose: "sit", dur: 4, fx: "z", fn(t, p) {
      const e = smooth(t / 0.9); p.hy += e * (24 + 2.5 * sin(t * 1.9)); p.hr = 8 * e; p.ly = 4 * e;
      p.eL = -10 * e; p.eR = 10 * e; p.tail = 1 - 0.8 * e; p.sq = 1 - 0.025 * e; p.eye = 1 - e;
      return t > 0.6 ? "sleep" : "open";
    } },
  };
  // Fast gestures must track their targets closely
  const FAST = new Set(["jump", "sq", "lpx", "lpy", "rpx", "rpy", "mo", "to"]);

  class Cat {
    constructor(el, { width = 260, timeScale = 1 } = {}) {
      this.el = el; this.timeScale = timeScale; this.x = 0; this.clock = 0; this.t = 0;
      el.innerHTML = markup(++uid);
      this.r = {};
      el.querySelectorAll("[data-p]").forEach((n) => (this.r[n.dataset.p] = n));
      this.pose = "side"; this.p = { ...SIDE }; this.face = "open"; this.swap = 1; this.blinkAt = 1.5;
      this.fxAt = 0; this.name = "idle"; this.job = null; this.raf = 0;
      this.setWidth(width);
      this.frame = this.frame.bind(this);
      this.render();
    }
    get scale() { return this.width / VIEW_W; }
    setWidth(w) { this.width = w; this.el.style.width = w + "px"; this.place(this.x); }
    /** Put the cat's centre at x without animating. */
    place(x) {
      this.x = x;
      this.el.style.transform = `translate3d(${x - (CENTER + 20) * this.scale}px,0,0)`;
    }
    begin(name, job) {
      if (!ACTIONS[name]) throw new Error(`Unknown cat action: ${name}`);
      this.settle(false);
      this.name = name; this.t = 0; this.fxAt = 0.3; this.job = job;
      const pose = ACTIONS[name].pose;
      if (pose !== this.pose) { this.pose = pose; this.swap = 0; }
      if (!this.raf) { this.last = performance.now(); this.raf = requestAnimationFrame(this.frame); }
    }
    settle(ok) { const j = this.job; this.job = null; if (j && j.done) j.done(ok); }
    play(name, { dur } = {}) {
      return new Promise((done) => this.begin(name, { done, dur: dur || ACTIONS[name].dur }));
    }
    loop(name) { this.begin(name, null); }
    walkTo(x) { return new Promise((done) => this.begin("walk", { done, to: max(x, this.x) })); }
    stop() { cancelAnimationFrame(this.raf); this.raf = 0; this.settle(false); this.r.fx.replaceChildren(); }

    frame(now) {
      const dt = min(0.05, (now - this.last) / 1000) * this.timeScale;
      this.last = now;
      this.raf = requestAnimationFrame(this.frame);
      this.tick(dt);
    }
    tick(dt) {
      this.clock += dt; this.t += dt; this.swap = min(1, this.swap + dt / 0.36);
      const a = ACTIONS[this.name], job = this.job;
      const dur = (job && job.dur) || a.dur;
      const target = { ...(this.pose === "side" ? SIDE : SIT) };
      this.face = a.fn(this.t, target, job ? dur : Infinity) || "open";
      if (this.clock > this.blinkAt) {
        const b = (this.clock - this.blinkAt) / 0.17;
        if (b < 1) target.eye *= abs(1 - 2 * b); else this.blinkAt = this.clock + 1.6 + Math.random() * 2.6;
      }
      for (const k in target) {
        const rate = k === "eye" ? 60 : FAST.has(k) ? 26 : 13;
        this.p[k] += (target[k] - this.p[k]) * (1 - exp(-rate * dt));
      }
      if (a.fx && this.t > this.fxAt && this.t < dur - 0.4) { this.fxAt = this.t + (a.fx === "z" ? 0.95 : 0.24); this.emit(a.fx); }
      if (job && job.to !== undefined) {
        // Move exactly as fast as the planted feet, so they never slide
        this.place(min(job.to, this.x + (STRIDE / (STANCE * CYCLE)) * this.scale * dt));
        if (this.x >= job.to) this.settle(true);
      } else if (job && this.t >= dur) this.settle(true);
      this.render();
    }

    emit(kind) {
      const n = document.createElementNS("http://www.w3.org/2000/svg", kind === "z" ? "text" : "path");
      const side = Math.random() < 0.5 ? -1 : 1;
      const x = kind === "z" ? 222 : 160 + side * (75 + Math.random() * 35), y = kind === "z" ? 92 : 100 + Math.random() * 40;
      if (kind === "z") { n.textContent = "z"; n.setAttribute("style", "font:800 30px ui-rounded,system-ui"); }
      else n.setAttribute("d", "M0 7C-14 -3 -8 -14 0 -7C8 -14 14 -3 0 7Z");
      n.setAttribute("fill", kind === "z" ? "#fff" : "#e5484d"); n.setAttribute("stroke", INK);
      n.setAttribute("stroke-width", "4"); n.setAttribute("paint-order", "stroke"); n.setAttribute("stroke-linejoin", "round");
      this.r.fx.append(n);
      const at = (dx, dy, s) => `translate(${x + dx}px,${y + dy}px) scale(${s})`;
      n.animate([{ transform: at(0, 0, 0.3), opacity: 0 }, { transform: at(8, -18, 1), opacity: 1, offset: 0.25 },
        { transform: at(24, -75, 1.15), opacity: 0 }], { duration: (kind === "z" ? 2000 : 1100) / this.timeScale, easing: "ease-out" })
        .finished.then(() => n.remove(), () => n.remove());
    }

    set(name, attrs) { const n = this.r[name]; for (const k in attrs) n.setAttribute(k, attrs[k]); }
    limb(id, x0, y0, cx, cy, x, y, rot = 0) {
      const d = `M${x0.toFixed(1)} ${y0.toFixed(1)}Q${cx.toFixed(1)} ${cy.toFixed(1)} ${x.toFixed(1)} ${y.toFixed(1)}`;
      const at = `translate(${x.toFixed(1)} ${y.toFixed(1)}) rotate(${rot.toFixed(1)})`;
      this.set(id, { d }); this.set(id + "Ink", { d });
      this.set(id + "Paw", { transform: at }); this.set(id + "PawInk", { transform: at });
      return at;
    }
    render() {
      const p = this.p, c = this.clock, r = this.r;
      // Change body behind a quick squash; the head glides across, so it reads as a turn
      const shown = this.swap < 0.5 ? (this.pose === "side" ? "sit" : "side") : this.pose;
      const side = shown === "side", walking = this.name === "walk";
      const sq = p.sq * (1 - 0.16 * sin(PI * this.swap)) * (1 + 0.007 * sin(c * 2.4));
      this.set("root", { transform: `translate(160 ${(GROUND - p.jump).toFixed(2)}) scale(${(2 - sq).toFixed(4)} ${sq.toFixed(4)}) translate(-160 -${GROUND})` });
      this.set("shadow", { rx: (side ? 94 : 82) - p.jump * 0.6, opacity: 0.18 - p.jump * 0.0015 });
      r.side.style.display = side ? "" : "none";
      r.sit.style.display = r.arms.style.display = side ? "none" : "";

      const w = (this.t / CYCLE) * TAU, bob = side && walking ? 2 * sin(2 * w + 0.6) : 0;
      if (side) {
        const foot = (offset) => {
          if (!walking) return [0, 0, 0];
          const u = (this.t / CYCLE + offset) % 1;
          if (u < STANCE) return [STRIDE / 2 - (STRIDE * u) / STANCE, 0, 0];
          const q = (u - STANCE) / (1 - STANCE);
          return [-STRIDE / 2 + STRIDE * smooth(q), -19 * sin(PI * q), 22 * sin(PI * 2 * q)];
        };
        const step = (id, hx, offset, bend, far) => {
          const [fx, fy, rot] = foot(offset), gx = hx + fx + 3, gy = 269 + fy - (far ? 3 : 0);
          this.limb(id, hx, 206, (hx + gx) / 2 + bend, (206 + gy) / 2 + 2, gx, gy, rot);
        };
        step("hn", 112, 0, -15, false); step("fn", 198, 0.25, 9, false);
        step("hf", 130, 0.5, -15, true); step("ff", 214, 0.75, 9, true);
        const s = 9 * sin(w), s2 = 13 * sin(w - 0.9);
        this.tail(`M98 ${184 + bob}C62 ${188 + s * 0.3} ${36 + s * 0.4} ${150 + s} ${54 + s2} ${94 - s * 0.4}`);
      } else {
        const reach = (id, dir, sx, x, y, pads) => {
          const dx = x - sx, dy = y - 200, dist = Math.hypot(dx, dy), slack = Math.sqrt(max(0, 46 * 46 - (dist * dist) / 4));
          const rot = y < 215 ? dir * 10 : 0;
          const at = this.limb(id, sx, 200, sx + dx / 2 + dir * slack * 0.9, 200 + dy / 2 + slack * 0.35, x, y, rot);
          this.set(id + "Pads", { transform: at, opacity: clamp(pads).toFixed(2) });
        };
        reach("aL", -1, 141, p.lpx, p.lpy, p.padL); reach("aR", 1, 179, p.rpx, p.rpy, p.padR);
        const s = p.tail * 9 * sin(c * 2), s2 = p.tail * 15 * sin(c * 2 - 0.9);
        this.tail(`M118 264C70 282 ${46 + s * 0.5} ${246 + s} ${60 + s2} ${206 - s * 0.3}`);
      }

      this.set("head", { transform: `translate(${p.hx.toFixed(2)} ${(p.hy - bob * 0.3).toFixed(2)}) rotate(${p.hr.toFixed(2)})` });
      this.set("bell", { transform: `translate(${p.lx * 0.5} 52) rotate(${(-p.hr * 1.4 + (walking ? 14 * sin(w * 2) : 0)).toFixed(1)})` });
      this.set("earL", { transform: `translate(${-33 + p.lx * 0.2} -28) rotate(${p.eL.toFixed(1)})` });
      this.set("earR", { transform: `translate(${33 + p.lx * 0.2} -28) rotate(${p.eR.toFixed(1)})` });
      this.set("face", { transform: `translate(${p.lx.toFixed(2)} ${p.ly.toFixed(2)})` });
      const open = this.face === "open", ey = max(0.08, p.eye).toFixed(3);
      this.set("eyeL", { transform: `translate(-24 4) scale(1 ${ey})` });
      this.set("eyeR", { transform: `translate(24 4) scale(1 ${ey})` });
      r.eyeL.style.display = r.eyeR.style.display = open ? "" : "none";
      r.happy.style.display = this.face === "happy" ? "" : "none";
      r.sleep.style.display = this.face === "sleep" ? "" : "none";
      const mo = max(0, p.mo);
      r.open.style.display = mo > 0.12 ? "" : "none"; r.mouth.style.display = mo > 0.12 ? "none" : "";
      this.set("open", { transform: `translate(0 21) scale(${(0.65 + 0.35 * min(1, mo)).toFixed(3)} ${mo.toFixed(3)}) translate(0 -20)` });
      r.tongue.style.display = p.to > 0.1 ? "" : "none";
      this.set("tongue", { transform: `translate(0 24) scale(1 ${max(0.1, p.to).toFixed(3)}) translate(0 -24)` });
      this.set("whL", { transform: `translate(-29 17) rotate(${p.wL.toFixed(1)})` });
      this.set("whR", { transform: `translate(29 17) rotate(${p.wR.toFixed(1)})` });
    }
    tail(d) { this.set("tail1", { d }); this.set("tail2", { d }); this.set("tail3", { d }); }
  }

  Cat.actions = Object.keys(ACTIONS);
  // What a lesson plays while waiting, when nobody answers, and after each answer
  Cat.lesson = { fidgets: ["whiskers", "lick", "tilt", "yawn"], tired: "sleep", yes: ["celebrate"], no: ["encourage"], later: [] };
  window.Cat = Cat;
})();
