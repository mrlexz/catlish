/* The company's leaderboard. */
async function openBoard() {
  $("status").textContent = "";
  $("boardList").replaceChildren(); $("boardPaper").hidden = true;
  $("boardJoin").hidden = account.signedIn && account.onBoard;
  $("boardJoin").textContent = account.signedIn ? "Tham gia trong Cài đặt" : "Đăng nhập trong Cài đặt";
  $("boardNote").textContent = account.signedIn ? "Đang tải…" : "Đăng nhập bằng email để xem mọi người học tới đâu.";
  go("board");
  if (!account.signedIn) return;
  let rows;
  try { rows = await invoke("get_board"); }
  catch (error) { $("boardNote").textContent = String(error); return; }
  if (screen() !== "board") return;
  $("boardNote").textContent = !rows.length ? "Chưa có ai tham gia."
    : account.onBoard ? "Xếp theo số từ bạn trả lời đúng từ thứ Hai." : "Bạn xem được, nhưng tên bạn chưa có trong bảng.";
  $("boardPaper").hidden = !rows.length;
  $("boardList").replaceChildren(...rows.map((r) => {
    const tr = document.createElement("tr"), same = rows.filter((o) => o.week > r.week).length + 1;
    tr.className = r.me ? "me" : "";
    tr.append(cell("td", same), cell("td", r.me ? `${r.name} (bạn)` : r.name), cell("td", r.week), cell("td", r.known), cell("td", r.streak ? `${r.streak} ngày` : "0"));
    return tr;
  }));
  $("boardList").querySelector(".me")?.scrollIntoView({ block: "nearest" });
}
$("boardOpen").onclick = openBoard;
$("boardBack").onclick = home;
$("boardJoin").onclick = () => invoke("show_settings");
