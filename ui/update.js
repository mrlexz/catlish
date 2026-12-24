/* The button that brings a new version; used by the home and the settings page. */
async function installUpdate(button, text) {
  button.disabled = true;
  text.textContent = "Đang tải bản mới…";
  // Called by the app while it downloads
  window.updating = (percent) => (text.textContent = percent < 100 ? `Đang tải bản mới: ${percent}%` : "Đang cài, Catlish sẽ tự mở lại…");
  // When it works the app restarts, so there is only something to do when it does not
  try { await invoke("install_update"); }
  catch (error) { text.textContent = String(error); button.textContent = "Thử lại"; button.disabled = false; }
}
