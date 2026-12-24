/* Added words: list, CSV import, removal. The learner's own, or the company's for whoever manages those. */
const MAX_FILE = 2e6; // bytes, far more than 2000 words
let fileText = null;
const SETS = {
  own: { list: "own_words", import: "import_words", remove: "remove_words", title: (n) => (n ? `Bộ ${n} từ của bạn` : "Thêm từ của bạn"), aria: "Các từ của bạn",
    note: "Bộ này được dạy như một chủ đề. Muốn học riêng bộ này, bỏ chọn các chủ đề khác trong Cài đặt.", other: "Sang bộ từ của công ty" },
  company: { list: "company_words", import: "import_company_words", remove: "remove_company_words", title: (n) => (n ? `Bộ ${n} từ của công ty` : "Thêm từ cho công ty"), aria: "Các từ của công ty",
    note: "Bạn sửa ở đây thì app của mọi người đổi theo sau vài phút.", other: "Sang từ của bạn" },
};
let set = "own";

const cell = (tag, text, lang) => Object.assign(document.createElement(tag), { textContent: text, lang: lang || "vi" });

async function openOwn(which = set) {
  set = which;
  fileText = null;
  $("status").textContent = "";
  $("ownFile").value = "";
  const list = await invoke(SETS[set].list);
  $("ownTitle").textContent = SETS[set].title(list.length);
  $("ownHelp").hidden = list.length > 0; $("ownList").hidden = !list.length; $("ownPreview").hidden = true;
  $("ownNote").hidden = !list.length && set === "own"; $("ownNote").textContent = SETS[set].note;
  $("ownList").setAttribute("aria-label", SETS[set].aria);
  $("ownSwitch").hidden = !account.admin; $("ownSwitch").textContent = SETS[set].other;
  $("ownPick").hidden = false; $("ownPick").textContent = list.length ? "Thêm từ file CSV" : "Chọn file CSV";
  $("ownSave").hidden = true; $("ownCancel").hidden = true;
  $("ownReview").hidden = !words.some(isOwn); $("ownClear").hidden = !list.length;
  $("ownList").replaceChildren(...list.map((w) => {
    const li = document.createElement("li");
    li.append(cell("strong", w.w, "en"), cell("span", w.mean));
    const b = button(li, "", () => remove(w.w));
    b.className = "text"; confirmFirst(b, "Xóa", "Xóa thật?");
    b.setAttribute("aria-label", `Xóa ${w.w}`);
    return li;
  }));
  go("own");
}
const isOwn = (w) => info.topics.some((t) => t.id === set && t.name === w.topic);

/** The first press only asks; the second one acts. */
function confirmFirst(b, label, question) {
  const act = b.onclick;
  let armed = false;
  const reset = () => { armed = false; b.textContent = label; };
  reset();
  b.onblur = b.onmouseleave = reset;
  b.onclick = () => { if (armed) { reset(); act(); } else { armed = true; b.textContent = question; } };
}
async function remove(word) {
  try { await invoke(SETS[set].remove, { word }); }
  catch (error) { $("status").textContent = `Chưa xóa được: ${error}`; return; }
  const place = $("ownList").scrollTop;
  await refresh();
  await openOwn();
  $("ownList").scrollTop = place;
}

async function readFile(file) {
  if (file.size > MAX_FILE) throw "File lớn quá, bộ từ chỉ chứa được 2000 từ.";
  const bytes = new Uint8Array(await file.arrayBuffer());
  // Excel's "Unicode Text" is UTF-16; everything else should be UTF-8
  const utf16 = bytes[0] === 0xff && bytes[1] === 0xfe;
  try { return new TextDecoder(utf16 ? "utf-16le" : "utf-8", { fatal: true }).decode(bytes); }
  catch { throw "File không đọc được tiếng Việt. Trong Excel, hãy lưu lại với kiểu “CSV UTF-8”."; }
}
async function preview(file) {
  $("status").textContent = "";
  let found;
  try {
    fileText = await readFile(file);
    found = await invoke(SETS[set].import, { text: fileText, save: false });
  } catch (error) { $("status").textContent = String(error); $("ownFile").value = ""; return; }
  const total = found.added + found.updated;
  $("ownTitle").textContent = `File có ${total} từ`;
  $("ownRows").replaceChildren(...found.sample.map((w) => {
    const tr = document.createElement("tr");
    tr.append(cell("td", w.w, "en"), cell("td", w.mean), cell("td", w.ex, "en"));
    return tr;
  }));
  const notes = [];
  if (total > found.sample.length) notes.push(`Đây là ${found.sample.length} từ đầu tiên.`);
  if (found.updated) notes.push(`${found.updated} từ đã có trong bộ sẽ được thay nội dung mới.`);
  if (found.skipped.length) {
    const some = found.skipped.slice(0, 3).map((s) => `dòng ${s.line} ${s.reason}`).join(", ");
    notes.push(`Bỏ qua ${found.skipped.length} dòng: ${some}${found.skipped.length > 3 ? "…" : "."}`);
  }
  $("ownNotes").textContent = notes.join(" ");
  $("ownHelp").hidden = $("ownList").hidden = $("ownNote").hidden = $("ownPick").hidden = $("ownReview").hidden = $("ownClear").hidden = $("ownSwitch").hidden = true;
  $("ownPreview").hidden = $("ownSave").hidden = $("ownCancel").hidden = false;
  $("ownSave").textContent = `Thêm ${total} từ`;
  $("ownFile").value = "";
}
async function save() {
  try { await invoke(SETS[set].import, { text: fileText, save: true }); }
  catch (error) { $("status").textContent = String(error); return; }
  react("celebrate");
  await refresh();
  await openOwn();
}

$("ownPick").onclick = () => $("ownFile").click();
$("ownFile").onchange = (e) => e.target.files[0] && preview(e.target.files[0]);
$("ownSave").onclick = save;
$("ownCancel").onclick = () => openOwn();
$("ownSwitch").onclick = () => openOwn(set === "own" ? "company" : "own");
$("ownReview").onclick = () => start(() => words.filter(isOwn));
$("ownClear").onclick = () => remove(null);
confirmFirst($("ownClear"), "Xóa cả bộ", "Bấm lần nữa để xóa");
$("ownBack").onclick = home;
