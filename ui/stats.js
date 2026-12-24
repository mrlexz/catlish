/* Statistics page. */
const MEMORY = ["Vừa quên", "Mới nhớ", "Nhớ khá chắc", "Đã thuộc"];

async function openStats() {
  $("status").textContent = "";
  let s;
  try { s = await invoke("get_stats"); }
  catch (error) { $("status").textContent = `Chưa đọc được thống kê: ${error}`; return; }
  $("met").textContent = s.memory[3] ? `Bạn đã gặp ${s.met} từ, thuộc ${s.memory[3]} từ` : `Bạn đã gặp ${s.met} từ`;
  const facts = [];
  if (s.streak > 1) facts.push(s.streak === s.best_streak ? `Bạn đang học ${s.streak} ngày liên tiếp, dài nhất từ trước đến nay.`
    : `Bạn đang học ${s.streak} ngày liên tiếp, kỷ lục là ${s.best_streak} ngày.`);
  else if (s.best_streak > 1) facts.push(`Chuỗi ngày học dài nhất của bạn là ${s.best_streak} ngày.`);
  if (s.reviews) facts.push(`Tháng qua bạn nhớ được ${Math.round((100 * s.remembered) / s.reviews)}% số lượt ôn.`);
  if (s.due_soon) facts.push(`Từ giờ đến hết ngày mai có ${s.due_soon} từ cần ôn.`);
  $("facts").textContent = facts.join(" ");
  drawDays(s.days);
  $("memory").replaceChildren(...MEMORY.map((name, i) => {
    const li = document.createElement("li");
    li.innerHTML = `<span></span><i><b style="width:${s.met ? (100 * s.memory[i]) / s.met : 0}%"></b></i><strong></strong>`;
    li.firstChild.textContent = name; li.lastChild.textContent = s.memory[i];
    return li;
  }));
  $("hardest").replaceChildren(...s.hardest.map((w) => {
    const li = document.createElement("li");
    li.innerHTML = `<strong lang="en"></strong><span></span><small></small>`;
    li.children[0].textContent = w.w; li.children[1].textContent = w.mean; li.children[2].textContent = `quên ${w.misses} lần`;
    return li;
  }));
  $("noHard").hidden = s.hardest.length > 0;
  go("stats");
}

/** Bars per day: new words at the bottom, reviews on top. */
function drawDays(days) {
  const top = Math.max(4, ...days.map((d) => d.new + d.reviews)), H = 92;
  // Round the axis up to a number that halves nicely
  const unit = 10 ** Math.floor(Math.log10(top)), max = [1, 2, 4, 6, 8, 10].map((n) => n * unit).find((n) => n >= top);
  $("scale").replaceChildren(...[max, max / 2, 0].map((n) => Object.assign(document.createElement("span"), { textContent: n })));
  const show = (d) => {
    $("dayInfo").textContent = d ? `Ngày ${d.date}: ${d.new} từ mới, ${d.reviews} lượt ôn` : "";
    $("legend").hidden = !!d;
  };
  $("days").replaceChildren(...days.map((d, i) => {
    const col = document.createElement("button");
    const bar = (kind, n, gap = 0) => (n ? `<i class="${kind}" style="height:${Math.max(2, (H * n) / max - gap)}px"></i>` : "");
    col.innerHTML = bar("reviews", d.reviews, d.new ? 2 : 0) + bar("new", d.new);
    col.setAttribute("aria-label", `Ngày ${d.date}: ${d.new} từ mới, ${d.reviews} lượt ôn`);
    if (i % 7 === 1) col.dataset.date = d.date;
    col.onmouseenter = col.onfocus = () => show(d);
    col.onmouseleave = col.onblur = () => show(null);
    return col;
  }));
  show(null);
}

$("statsOpen").onclick = openStats;
$("statsBack").onclick = home;
addEventListener("keydown", (e) => { if (e.key === "Escape" && ["stats", "own"].includes(screen())) home(); });
