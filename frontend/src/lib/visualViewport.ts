let cleanupSync: (() => void) | null = null

/** Returns true on fine-pointer (mouse/trackpad) devices or non-browser/unsupported envs. */
export function isFinePointer(): boolean {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
    return true
  }
  return window.matchMedia("(pointer: fine)").matches
}

function isMobileOrCoarse(): boolean {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
    return false
  }
  return (
    window.matchMedia("(max-width: 767px)").matches ||
    window.matchMedia("(pointer: coarse)").matches
  )
}

function isFocusableTextControl(el: EventTarget | null): el is HTMLElement {
  if (!(el instanceof HTMLElement)) return false
  if (el instanceof HTMLInputElement) {
    if (el.readOnly || el.disabled) return false
    const ignored = new Set(["checkbox", "radio", "file", "hidden", "button", "submit", "reset"])
    return !ignored.has(el.type)
  }
  if (el instanceof HTMLTextAreaElement) {
    return !el.readOnly && !el.disabled
  }
  if (el instanceof HTMLSelectElement) {
    return !el.disabled
  }
  return false
}

function scrollFocusedControlIntoVisualViewport(target: HTMLElement) {
  if (typeof window === "undefined" || target !== document.activeElement) return
  const vv = window.visualViewport
  if (vv && vv.scale > 1.05) return

  const rect = target.getBoundingClientRect()
  const visibleTop = (vv?.offsetTop ?? 0) + 72
  const visibleBottom = (vv ? vv.offsetTop + vv.height : window.innerHeight) - 16

  if (rect.bottom > visibleBottom || rect.top < visibleTop) {
    target.scrollIntoView({ behavior: "smooth", block: "center", inline: "nearest" })
  }
}

/**
 * Keeps CSS custom properties (`--vv-height`, `--vv-offset-top`, `--vv-keyboard-inset`)
 * in sync with `window.visualViewport` and ensures focused inputs scroll into the
 * unobstructed area when the mobile virtual keyboard opens.
 */
export function initVisualViewportSync(): () => void {
  if (typeof window === "undefined") {
    return () => {}
  }
  if (cleanupSync) {
    return cleanupSync
  }

  const root = document.documentElement
  const vv = window.visualViewport
  let rafId = 0
  let focusTimer = 0
  let activeControl: HTMLElement | null = null

  const applySync = () => {
    rafId = 0
    if (vv) {
      if (vv.scale <= 1.05) {
        const height = Math.round(vv.height)
        const offsetTop = Math.round(vv.offsetTop)
        const keyboardInset = Math.max(0, Math.round(window.innerHeight - vv.height - vv.offsetTop))

        root.style.setProperty("--vv-height", `${height}px`)
        root.style.setProperty("--vv-offset-top", `${offsetTop}px`)
        root.style.setProperty("--vv-keyboard-inset", `${keyboardInset}px`)

        if (keyboardInset > 120) {
          root.dataset.keyboardOpen = "true"
        } else {
          delete root.dataset.keyboardOpen
        }
      }
    } else {
      root.style.setProperty("--vv-height", `${Math.round(window.innerHeight)}px`)
      root.style.setProperty("--vv-offset-top", "0px")
      root.style.setProperty("--vv-keyboard-inset", "0px")
      delete root.dataset.keyboardOpen
    }

    if (activeControl && isMobileOrCoarse()) {
      scrollFocusedControlIntoVisualViewport(activeControl)
    }
  }

  const scheduleSync = () => {
    if (rafId) return
    rafId = window.requestAnimationFrame(applySync)
  }

  const onFocusIn = (e: FocusEvent) => {
    if (!isMobileOrCoarse()) return
    if (!isFocusableTextControl(e.target)) {
      activeControl = null
      return
    }
    const target = e.target
    activeControl = target
    window.clearTimeout(focusTimer)
    focusTimer = window.setTimeout(() => {
      scrollFocusedControlIntoVisualViewport(target)
    }, 300)
  }

  const onFocusOut = () => {
    window.clearTimeout(focusTimer)
    activeControl = null
  }

  applySync()

  vv?.addEventListener("resize", scheduleSync)
  vv?.addEventListener("scroll", scheduleSync)
  window.addEventListener("resize", scheduleSync)
  window.addEventListener("orientationchange", scheduleSync)
  document.addEventListener("focusin", onFocusIn)
  document.addEventListener("focusout", onFocusOut)

  const cleanup = () => {
    if (rafId) window.cancelAnimationFrame(rafId)
    window.clearTimeout(focusTimer)
    vv?.removeEventListener("resize", scheduleSync)
    vv?.removeEventListener("scroll", scheduleSync)
    window.removeEventListener("resize", scheduleSync)
    window.removeEventListener("orientationchange", scheduleSync)
    document.removeEventListener("focusin", onFocusIn)
    document.removeEventListener("focusout", onFocusOut)
    delete root.dataset.keyboardOpen
    root.style.removeProperty("--vv-height")
    root.style.removeProperty("--vv-offset-top")
    root.style.removeProperty("--vv-keyboard-inset")
    if (cleanupSync === cleanup) {
      cleanupSync = null
    }
  }

  cleanupSync = cleanup
  return cleanup
}
