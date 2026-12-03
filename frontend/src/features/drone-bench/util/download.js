/* Files the bench offers to save: through the claude.ai artifact "downloads" capability when there is one, else a normal link. */
export async function saveFile(name, data) {
  try { const d = window.claude?.use ? await window.claude.use("downloads") : null; if (d) { await d.save({ filename: name, data }); return true; } } catch (e) { if (e?.code === "declined") return false; }
  try { const blob = data instanceof Blob ? data : new Blob([data]); const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = name; document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 2000); return true; } catch (e) { return false; }
}
