/* Quiz: ten questions at most, made by the app from the words already met. */
const QUIZ_FROM = 4; // words needed before a quiz makes sense
const ASK = { meaning: "Từ này nghĩa là gì?", word: "Từ nào có nghĩa này?", listen: "Bạn nghe thấy từ nào?", type: "Gõ từ còn thiếu" };
let quiz = [], asked = 0, right = 0, wrong = [], question = null, retried = false;

const plain = (text) => text.toLowerCase().replace(/[’‘]/g, "'").replace(/\s+/g, " ").trim();
/** One letter added, missing or changed, or two swapped. */
function nearly(a, b) {
  if (b.length < 5 || a === b) return false;
  let i = 0, j = 0;
  while (i < a.length && a[i] === b[i]) i++;
  while (j < a.length - i && j < b.length - i && a.at(-1 - j) === b.at(-1 - j)) j++;
  const restA = a.slice(i, a.length - j), restB = b.slice(i, b.length - j);
  return (restA.length <= 1 && restB.length <= 1) || (restA.length === 2 && restA === restB[1] + restB[0]);
}

async function startQuiz() {
  $("status").textContent = "";
  try { quiz = await invoke("get_quiz"); }
  catch (error) { $("status").textContent = `Chưa mở được quiz: ${error}`; return; }
  if (!quiz.length) return;
  asked = right = 0; wrong = [];
  go("quiz");
  ask();
}

function ask() {
  const q = (question = quiz[asked]);
  retried = false;
  $("quiz").classList.remove("answered");
  $("quizCount").textContent = `Câu ${asked + 1}/${quiz.length}`;
  $("quizBar").style.width = `${(100 * asked) / quiz.length}%`;
  $("task").textContent = q.kind === "type" && !q.gap ? "Gõ từ có nghĩa này" : ASK[q.kind];
  $("prompt").textContent = { meaning: q.w, word: q.mean, listen: "", type: q.mean }[q.kind];
  $("prompt").lang = q.kind === "meaning" ? "en" : "vi";
  $("hear").hidden = q.kind !== "listen";
  $("sentence").textContent = q.kind === "type" && q.gap ? q.gap.join("_____") : "";
  $("solution").hidden = true; $("verdict").textContent = "";
  $("options").hidden = q.kind === "type"; $("typing").hidden = q.kind !== "type";
  $("options").replaceChildren();
  q.options.forEach((text, i) => {
    const b = button($("options"), "<kbd></kbd><span></span>", () => choose(i));
    b.firstChild.textContent = i + 1; b.lastChild.textContent = text;
    b.lang = q.kind === "meaning" ? "vi" : "en";
  });
  if (q.kind === "type") {
    $("typed").value = ""; $("typed").disabled = false;
    $("typed").placeholder = `${q.w[0]}…  (${q.w.replace(/[^a-z]/gi, "").length} chữ cái)`;
    $("typed").focus();
  } else document.activeElement?.blur();
  if (q.kind === "listen") hear();
}
function hear() { if (question) { pronounce(question.w); react("speak"); } }

function choose(i) {
  if (!question) return;
  const buttons = $("options").children, ok = i === question.right;
  buttons[question.right].classList.add("good");
  if (!ok) buttons[i].classList.add("bad");
  settle(ok);
}
function submit() {
  const text = plain($("typed").value), target = plain(question.w);
  if (!text) return;
  if (!retried && nearly(text, target)) {
    retried = true;
    $("verdict").textContent = "Gần đúng rồi, xem lại chính tả nhé.";
    return;
  }
  settle(text === target);
}

async function settle(ok) {
  const q = question;
  question = null; // one answer each
  for (const b of $("options").children) b.disabled = true;
  $("typed").disabled = true;
  try { await invoke("practise", { word: q.w, remembered: ok }); $("status").textContent = ""; }
  catch (error) { $("status").textContent = `Chưa lưu được câu này: ${error}`; }
  if (screen() !== "quiz") return; // left while saving
  if (ok) right++; else wrong.push(q);
  asked++;
  react(ok ? "celebrate" : "encourage"); speak(ok ? "yes" : "forgot");
  $("quiz").classList.add("answered");
  $("verdict").textContent = ok ? "Đúng rồi!" : `Chưa đúng, ${host.name} sẽ nhắc lại từ này.`;
  $("task").textContent = ""; $("prompt").textContent = ""; $("hear").hidden = true;
  $("solution").hidden = false;
  $("solWord").textContent = q.w; $("solIpa").textContent = q.ipa; $("solMean").textContent = q.mean;
  $("sentence").textContent = q.ex;
  $("quizBar").style.width = `${(100 * asked) / quiz.length}%`;
  $("next").textContent = asked < quiz.length ? "Câu tiếp" : "Xem kết quả";
  $("next").focus();
}
async function next() {
  if (question || screen() !== "quiz") return;
  if (asked < quiz.length) return ask();
  go("done");
  await refresh();
  finish(right === quiz.length ? "Đúng hết!" : "Xong quiz!",
    `Bạn trả lời đúng ${right} trên ${quiz.length} câu.${wrong.length ? " Các từ cần xem lại:" : ""}`,
    "Làm quiz nữa", startQuiz, wrong);
}

$("quizStart").onclick = startQuiz;
$("hear").onclick = hear;
$("next").onclick = next;
$("skip").onclick = () => question && settle(false);
$("quizLeave").onclick = home;
$("typing").onsubmit = (e) => { e.preventDefault(); if (question) submit(); };
addEventListener("keydown", (e) => {
  if (screen() !== "quiz" || e.metaKey || e.ctrlKey || e.repeat) return;
  if (e.key === "Escape") return home();
  if (question?.options[e.key - 1]) { e.preventDefault(); choose(e.key - 1); }
});
