/* Save generated firmware, CSV logs, and Gerber archives via browser download. */
export async function saveFile(name, data) {
  try {
    const blob = data instanceof Blob ? data : new Blob([data]);
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = name;
    document.body.appendChild(a);
    a.click();
    setTimeout(() => {
      URL.revokeObjectURL(a.href);
      a.remove();
    }, 2000);
    return true;
  } catch (e) {
    return false;
  }
}
