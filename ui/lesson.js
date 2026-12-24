/*
 * One visit of the cat: walk in, greet, show a word card, react, walk out.
 * Used by both the desktop overlay and preview/index.html.
 *
 * A card with review: true hides the meaning until the learner asks for it.
 *
 * A card with welcome: true asks for a level first; onLevel then returns the first word.
 *
 * host: { character: "cat" | "boss", name, mood } says who comes in; the boss also talks.
 *
 * hooks: onCard(rect | null) when the card appears, resizes or goes away,
 *        onAnswer("yes" | "no" | "later") as soon as a button is pressed,
 *        onLevel(level) returns a promise of the first card,
 *        onDone(result) once the cat has left ("yes" | "no" | "later" | "timeout").
 */
(function () {
  const WAIT_MS = 20000, POP_MS = 350;
  const pick = (list) => list[Math.floor(Math.random() * list.length)];
  const CARD = `
    <p class="says"><b></b><span></span></p>
    <div class="hello"><h1>Chào bạn!</h1><p>Bạn muốn học từ mới ở cấp nào?</p>
      <div class="levels">
        <button data-l="A1"><strong>A1 <small>Sơ cấp</small></strong><span lang="en">hungry, friend</span></button>
        <button data-l="A2"><strong>A2 <small>Tiền trung cấp</small></strong><span lang="en">manager, polite</span></button>
        <button data-l="B1"><strong>B1 <small>Trung cấp</small></strong><span lang="en">client, honest</span></button>
        <button data-l="B2"><strong>B2 <small>Trung cấp cao</small></strong><span lang="en">negotiate, curious</span></button>
        <button data-l="C1"><strong>C1 <small>Cao cấp</small></strong><span lang="en">heritage, eager</span></button>
        <button data-l="C2"><strong>C2 <small>Thành thạo</small></strong><span lang="en">meticulous, wistful</span></button>
      </div>
      <p class="col">Bạn đổi lại được trong Cài đặt.</p></div>
    <div class="word"><h1 data-f="w" lang="en"></h1>
      <button class="say" aria-label="Nghe phát âm"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M4 9.5v5h4l5 4v-13l-5 4z" fill="currentColor"/><path d="M16.5 9a4.5 4.5 0 0 1 0 6M19 6.5a8 8 0 0 1 0 11"/></svg></button></div>
    <div class="about"><span class="ipa" data-f="ipa"></span><span class="level" data-f="level"></span><span class="level again">Ôn lại</span></div>
    <p class="mean" data-f="mean"></p>
    <p data-f="ex" lang="en"></p><p class="col" data-f="col" lang="en"></p>
    <div class="answers ask"><button class="yes" data-reveal>Xem nghĩa</button><button data-a="later">Để sau</button></div>
    <div class="answers grade"><button class="yes" data-a="yes">Đã nhớ</button><button data-a="no">Chưa nhớ</button><button data-a="later">Để sau</button></div>`;

  class Lesson {
    constructor(stage, { width = 280, host = {}, onCard = () => {}, onAnswer = () => {}, onLevel = async () => null, onDone = () => {} } = {}) {
      this.stage = stage; this.onCard = onCard; this.onAnswer = onAnswer; this.onLevel = onLevel; this.onDone = onDone; this.run = 0;
      stage.classList.add("lesson");
      this.host = host; this.Puppet = host.character === "boss" ? Boss : Cat;
      stage.classList.toggle("boss", this.Puppet !== Cat);
      const catEl = Object.assign(document.createElement("div"), { className: "cat" });
      this.card = Object.assign(document.createElement("section"), { className: "card", hidden: true, innerHTML: CARD });
      this.card.setAttribute("aria-live", "polite");
      stage.append(catEl, this.card);
      this.cat = new this.Puppet(catEl, { width });
      this.setWidth(width);
      this.card.querySelector(".say").onclick = () => this.pronounce();
      this.card.querySelectorAll("[data-a]").forEach((b) => (b.onclick = () => this.answer(b.dataset.a)));
      this.card.querySelectorAll("[data-l]").forEach((b) => (b.onclick = () => this.chooseLevel(b.dataset.l)));
      this.card.querySelector("[data-reveal]").onclick = () => this.reveal();
    }
    get mid() { return this.stage.clientWidth / 2; }
    get outside() { return this.cat.width * 0.6; }
    setWidth(w) { this.cat.setWidth(w); this.stage.style.setProperty("--gap", w * 0.36 + "px"); }

    /** A line above the card, or on its own. Only the boss has any. */
    say(kind, alone = false) {
      if (!this.Puppet.line) return;
      const box = this.card.querySelector(".says");
      box.firstChild.textContent = this.host.name; box.lastChild.textContent = this.Puppet.line(kind, this.host.mood);
      this.card.classList.toggle("alone", alone);
      if (alone) this.card.hidden = false;
    }
    showCard(word) {
      this.word = word;
      this.say(word.welcome ? "welcome" : word.review ? "review" : "hello");
      this.card.querySelectorAll("[data-f]").forEach((n) => (n.textContent = word[n.dataset.f] || ""));
      this.card.classList.toggle("welcome", !!word.welcome);
      this.card.classList.toggle("review", !!word.review);
      this.card.classList.toggle("recall", !!word.review);
      this.card.hidden = false;
      this.fitWord();
      // Measure after the pop-in, when the card has its final size
      setTimeout(() => this.reportCard(), POP_MS);
    }
    /** Make the word as large as it can be without breaking inside it or needing a third line. */
    fitWord() {
      const h1 = this.card.querySelector("h1[data-f]");
      h1.style.overflowWrap = "normal";
      for (let size = 32; size >= 18; size--) {
        h1.style.fontSize = size + "px";
        if (h1.scrollWidth <= h1.clientWidth && h1.scrollHeight <= h1.clientHeight + 1) break;
      }
      h1.style.overflowWrap = "";
    }
    reportCard() { if (!this.card.hidden) this.onCard(this.card.getBoundingClientRect()); }
    reveal() {
      this.waitUntil = performance.now() + WAIT_MS;
      this.card.classList.remove("recall");
      this.reportCard();
    }
    hideCard() { if (this.card.hidden) return; this.card.hidden = true; this.card.classList.remove("alone"); speechSynthesis.cancel(); this.onCard(null); }

    // Every step stops quietly when a newer command has taken over
    async step(id, promise) { return (await promise) && id === this.run; }

    async start(word) {
      const id = ++this.run;
      this.hideCard();
      if (matchMedia("(prefers-reduced-motion:reduce)").matches) this.cat.place(this.mid);
      else { this.cat.place(-this.outside); if (!(await this.step(id, this.cat.walkTo(this.mid)))) return; }
      if (!(await this.step(id, this.cat.play("wave")))) return;
      this.showCard(word);
      this.waitUntil = performance.now() + WAIT_MS;
      this.wait(id);
    }
    async wait(id) {
      let last = "";
      for (;;) {
        if (!(await this.step(id, this.cat.play("idle", { dur: 1.4 + Math.random() * 1.6 })))) return;
        if (performance.now() > this.waitUntil) {
          if (this.Puppet.line) { this.hideCard(); this.say("tired", true); }
          if (await this.step(id, this.cat.play(this.Puppet.lesson.tired))) this.leave(id, "timeout");
          return;
        }
        last = pick(this.Puppet.lesson.fidgets.filter((f) => f !== last));
        if (!(await this.step(id, this.cat.play(last)))) return;
      }
    }
    async leave(id, result) {
      this.hideCard();
      if (!(await this.step(id, this.cat.play("wave", { dur: 1.6 })))) return;
      if (!(await this.step(id, this.cat.walkTo(this.stage.clientWidth + this.outside)))) return;
      this.cat.stop();
      this.onDone(result);
    }
    async answer(kind) {
      this.onAnswer(kind);
      const id = ++this.run;
      this.hideCard();
      const act = pick(this.Puppet.lesson[kind]);
      if (act) {
        this.say(kind === "no" && this.word.review ? "forgot" : kind, true);
        if (!(await this.step(id, this.cat.play(act, this.Puppet.line && { dur: 2.6 })))) return;
      }
      this.leave(id, kind);
    }
    async chooseLevel(level) {
      const id = ++this.run;
      this.hideCard();
      const [first] = await Promise.all([this.onLevel(level).catch(() => null), this.cat.play("celebrate")]);
      if (id !== this.run) return;
      if (!first) return this.leave(id, "later");
      this.showCard(first);
      this.waitUntil = performance.now() + WAIT_MS;
      this.wait(id);
    }
    async pronounce() {
      const id = ++this.run;
      this.waitUntil = performance.now() + WAIT_MS;
      const u = new SpeechSynthesisUtterance(this.word.w);
      u.lang = "en-US"; u.rate = 0.85;
      speechSynthesis.cancel(); speechSynthesis.speak(u);
      if (await this.step(id, this.cat.play("speak"))) this.wait(id);
    }
    /** Show a single action (preview page only). */
    async demo(name) {
      const id = ++this.run;
      this.hideCard();
      if (name === "walk") {
        this.cat.place(-this.outside);
        if (!(await this.step(id, this.cat.walkTo(this.stage.clientWidth + this.outside)))) return;
        name = "idle";
      }
      this.cat.place(this.mid);
      if (name !== "idle" && !(await this.step(id, this.cat.play(name)))) return;
      this.cat.loop("idle");
    }
  }
  window.Lesson = Lesson;
})();
