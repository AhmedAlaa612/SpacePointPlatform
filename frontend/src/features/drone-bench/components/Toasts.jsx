/* Small toast messages for the whole bench: const notify = useToasts(); notify("Saved", "ok"). */
import { createContext, useCallback, useContext, useRef, useState } from "react";
const Ctx = createContext(() => {});
export const useToasts = () => useContext(Ctx);
export function ToastHost({ children }) {
  const [list, setList] = useState([]); const id = useRef(0);
  const notify = useCallback((text, kind = "info", ms = 3200) => { const n = ++id.current; setList(l => [...l.slice(-3), { n, text, kind }]); setTimeout(() => setList(l => l.filter(t => t.n !== n)), ms); }, []);
  return <Ctx.Provider value={notify}>{children}<div className="db-toasts" role="status" aria-live="polite">{list.map(t => <div key={t.n} className={"db-toast " + t.kind}>{t.text}</div>)}</div></Ctx.Provider>;
}
