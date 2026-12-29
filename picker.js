// Highlights what's under the mouse; a click or Enter sends it to the print preview.
(() => {
  if (globalThis.__printPickerStop) return globalThis.__printPickerStop(); // icon clicked again: turn off

  const TABLES = 'table,[role="table"],[role="grid"],[role="treegrid"]';
  const host = document.createElement("div");
  host.style.cssText = "all:initial;position:fixed;inset:0;z-index:2147483647;pointer-events:none";
  const shadow = host.attachShadow({ mode: "closed" });
  const box = document.createElement("div");
  box.style.cssText = "position:fixed;display:none;box-sizing:border-box;border:2px solid #2563eb;background:rgba(37,99,235,.12);border-radius:3px";
  const bar = document.createElement("div");
  bar.style.cssText = "position:fixed;left:50%;bottom:20px;transform:translateX(-50%);padding:10px 16px;border-radius:8px;background:#111827;color:#fff;font:14px/1.4 system-ui,sans-serif;box-shadow:0 4px 16px rgba(0,0,0,.3);white-space:nowrap";
  const HELP = "Click what you want to print  ·  ↑ bigger  ·  ↓ smaller  ·  Enter print  ·  Esc cancel";
  bar.textContent = HELP;
  shadow.append(box, bar);
  document.documentElement.append(host);

  let hovered = null, current = null, adjusted = false;

  const up = (el) => el.parentElement ?? el.getRootNode().host ?? null;
  function draw() {
    if (!current?.isConnected) { box.style.display = "none"; return; }
    const r = current.getBoundingClientRect();
    Object.assign(box.style, { display: "block", left: `${r.left}px`, top: `${r.top}px`, width: `${r.width}px`, height: `${r.height}px` });
  }
  function onMove(e) {
    const target = e.composedPath()[0];
    if (!(target instanceof Element) || target === hovered) return;
    if (adjusted && current) {
      // Keep a size chosen with the arrow keys until the mouse leaves it.
      const r = current.getBoundingClientRect();
      if (e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom) return;
    }
    adjusted = false;
    hovered = target;
    current = target.closest(TABLES) ?? target;
    draw();
  }
  const block = (e) => { e.preventDefault(); e.stopImmediatePropagation(); };
  function onClick(e) { block(e); if (e.isTrusted) pick(); }
  function onKey(e) {
    if (!["Escape", "Enter", "ArrowUp", "ArrowDown"].includes(e.key)) return;
    block(e);
    if (e.key === "Escape") return stop();
    if (e.key === "Enter") return pick();
    if (!current) return;
    if (e.key === "ArrowUp") {
      const parent = up(current);
      if (parent && parent !== document.documentElement) current = parent;
    } else {
      let child = hovered;
      while (child && child !== current && up(child) !== current) child = up(child);
      if (child) current = child;
    }
    adjusted = true;
    draw();
  }
  async function pick() {
    if (!current) return;
    const { toRows, toHtml } = globalThis.__printPickerExtract;
    try {
      const payload = { title: document.title, rows: toRows(current), html: toHtml(current) };
      if (payload.html.length > 6e6) payload.html = ""; // Chrome's temporary storage holds 10 MB; the clean table still works
      if (!payload.rows.length) { bar.textContent = "No text there. Pick something else, or press Esc."; return; }
      const reply = await chrome.runtime.sendMessage({ type: "print-picker", payload });
      if (!reply?.ok) throw new Error(reply?.error ?? "no reply");
      stop();
    } catch (err) {
      bar.textContent = `Couldn't open the preview (${err.message}). Try a smaller area, or press Esc.`;
    }
  }

  const PRESSES = ["pointerdown", "pointerup", "mousedown", "mouseup"];
  function stop() {
    removeEventListener("mousemove", onMove, true);
    removeEventListener("click", onClick, true);
    removeEventListener("keydown", onKey, true);
    removeEventListener("scroll", draw, true);
    removeEventListener("resize", draw);
    PRESSES.forEach((t) => removeEventListener(t, block, true));
    host.remove();
    delete globalThis.__printPickerStop;
  }
  addEventListener("mousemove", onMove, true);
  addEventListener("click", onClick, true);
  addEventListener("keydown", onKey, true);
  addEventListener("scroll", draw, true);
  addEventListener("resize", draw);
  PRESSES.forEach((t) => addEventListener(t, block, true));
  globalThis.__printPickerStop = stop;
})();
