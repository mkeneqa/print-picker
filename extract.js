// Turns a page element into plain rows, or into a styled HTML copy.
// A row is a list of { text, header, colspan, rowspan, right }.
(() => {
  const SKIP = "script,style,noscript,template,iframe,object,embed,link,meta";
  const tidy = (s) => s.replace(/[ \t\u00a0]+/g, " ").replace(/ ?\n ?/g, "\n").replace(/\n{2,}/g, "\n").trim();

  function visible(el) {
    // display:contents has no box of its own; its children are checked instead.
    if (getComputedStyle(el).display === "contents") return true;
    if (el.checkVisibility && !el.checkVisibility({ visibilityProperty: true })) return false;
    const r = el.getBoundingClientRect();
    // Text clipped to 1px is there for screen readers only.
    return !(r.width <= 1 && r.height <= 1 && getComputedStyle(el).overflow !== "visible");
  }

  function controlText(el) {
    if (el.tagName === "SELECT") return el.selectedOptions[0]?.text ?? "";
    if (el.tagName === "TEXTAREA") return el.value;
    if (el.type === "checkbox" || el.type === "radio") return el.checked ? "☑" : "☐";
    return ["password", "hidden", "file", "submit", "button", "image"].includes(el.type) ? "" : el.value;
  }

  // Text drawn by CSS (::before / ::after), such as the CAD Equivalent extension's amounts.
  function drawnText(el, which) {
    const css = getComputedStyle(el, which);
    if (!css.content || css.content === "none" || css.content === "normal") return "";
    if (css.display === "none" || css.visibility === "hidden" || css.opacity === "0") return "";
    // Depending on version, Chrome gives attr(name) either as is or already filled in.
    const content = css.content.replace(/attr\(\s*([\w-]+)[^)]*\)/g, (_, name) => JSON.stringify(el.getAttribute(name) ?? ""));
    const strings = content.split(/" \/ /)[0].match(/"(?:[^"\\]|\\.)*("|$)/g) ?? [];
    return strings.map((t) => t.replace(/^"|"$/g, "").replace(/\\(.)/g, "$1")).join("")
      .replace(/[\ue000-\uf8ff]/g, "").trim(); // icon-font glyphs would print as boxes
  }
  const GAP = "\u2003"; // a wide space, which tidy() leaves alone

  // Visible pieces of text with their position on the page, one per block.
  function textBlocks(root) {
    const groups = new Map();
    let before = ""; // ::before text waiting for the text it sits in front of
    let last = null;
    let adds = 0;
    const blockOf = (el) => {
      while (el !== root && el.parentElement && getComputedStyle(el).display === "inline") el = el.parentElement;
      return el;
    };
    const add = (owner, text, rect) => {
      if (!text || !rect.width || !rect.height) return;
      text = before + text;
      before = "";
      adds++;
      const g = groups.get(owner);
      last = g ?? { owner, text, left: rect.left, right: rect.right, top: rect.top, bottom: rect.bottom };
      if (!g) {
        groups.set(owner, last);
        return;
      }
      g.text += text;
      g.left = Math.min(g.left, rect.left);
      g.right = Math.max(g.right, rect.right);
      g.top = Math.min(g.top, rect.top);
      g.bottom = Math.max(g.bottom, rect.bottom);
    };
    const visit = (node) => {
      if (node.nodeType === Node.TEXT_NODE) {
        const owner = blockOf(node.parentElement ?? node.getRootNode().host);
        if (!node.data.trim()) {
          if (groups.has(owner)) groups.get(owner).text += " ";
          return;
        }
        const range = document.createRange();
        range.selectNodeContents(node);
        add(owner, node.data.replace(/\s+/g, " "), range.getBoundingClientRect());
        return;
      }
      if (node.nodeType !== Node.ELEMENT_NODE || node.matches(SKIP) || node instanceof SVGElement) return;
      if (!visible(node)) return;
      if (node.matches("input,select,textarea")) {
        add(node, controlText(node), node.getBoundingClientRect());
        return;
      }
      if (node.tagName === "BR") {
        for (const g of groups.values()) if (g.owner.contains(node)) g.text += "\n";
        return;
      }
      const kids = node.shadowRoot ? node.shadowRoot.childNodes
        : node.tagName === "SLOT" && node.assignedNodes().length ? node.assignedNodes()
        : node.childNodes;
      const outer = before;
      const lead = drawnText(node, "::before");
      const tail = drawnText(node, "::after");
      const start = adds;
      if (lead) before += lead + GAP;
      kids.forEach(visit);
      if (adds === start) {
        // Nothing but drawn text in here.
        before = outer;
        if (lead || tail) add(blockOf(node), [lead, tail].filter(Boolean).join(GAP), node.getBoundingClientRect());
      } else if (tail) last.text += GAP + tail;
    };
    visit(root);
    return [...groups.values()].map((g) => ({ ...g, text: tidy(g.text) })).filter((g) => g.text);
  }

  const cellText = (el) => textBlocks(el).map((b) => b.text).join("\n");
  const cell = (el, header) => ({
    text: cellText(el),
    header,
    colspan: el.colSpan || Number(el.getAttribute("aria-colspan")) || 1,
    rowspan: el.rowSpan || 1,
    right: ["right", "end"].includes(getComputedStyle(el).textAlign),
  });
  const keep = (rows) => rows.filter((r) => r.some((c) => c.text));

  const fromTable = (table) =>
    keep([...table.rows].filter(visible).map((tr) =>
      [...tr.cells].filter(visible).map((c) => cell(c, c.tagName === "TH" || tr.parentElement.tagName === "THEAD"))));

  const fromRoles = (root) =>
    keep([...root.querySelectorAll('[role="row"]')].filter(visible).map((row) =>
      [...row.querySelectorAll('[role="cell"],[role="gridcell"],[role="columnheader"],[role="rowheader"]')]
        .filter((c) => c.closest('[role="row"]') === row && visible(c))
        .map((c) => cell(c, /header$/.test(c.getAttribute("role"))))));

  // Anything else: rebuild the rows and columns from where the text sits on screen.
  function fromLayout(root) {
    const blocks = textBlocks(root).sort((a, b) => a.top - b.top || a.left - b.left);
    const rows = [];
    for (const b of blocks) {
      const row = rows.at(-1);
      if (row && Math.min(b.bottom, row.bottom) - Math.max(b.top, row.top) > 2) {
        row.blocks.push(b);
        row.bottom = Math.max(row.bottom, b.bottom);
      } else rows.push({ top: b.top, bottom: b.bottom, blocks: [b] });
    }
    // Merge blocks that overlap left to right into columns.
    const merge = (items) => {
      const cols = [];
      for (const b of [...items].sort((a, c) => a.left - c.left)) {
        const last = cols.at(-1);
        if (last && b.left < last.right - 1) last.right = Math.max(last.right, b.right);
        else cols.push({ left: b.left, right: b.right });
      }
      return cols;
    };
    // A lone line inside the same box as the row above it (a date under a shop name) belongs to that row.
    const boxOf = (row) => {
      let box = row.blocks[0].owner;
      while (box && box !== root && !row.blocks.every((b) => box.contains(b.owner))) box = box.parentElement;
      return box === root ? null : box;
    };
    const wide = rows.filter((r) => merge(r.blocks).length > 1);
    for (const row of wide) {
      const box = boxOf(row);
      const holds = (r) => r.blocks.every((b) => box.contains(b.owner));
      if (!box || wide.some((r) => r !== row && holds(r))) continue;
      for (const extra of rows.filter((r) => r !== row && holds(r))) {
        row.blocks.push(...extra.blocks);
        rows.splice(rows.indexOf(extra), 1);
      }
    }
    // Text of one cell: pieces side by side stay on one line.
    const join = (items) => {
      let text = "", prev = null;
      for (const b of [...items].sort((a, c) => a.top - c.top || a.left - c.left)) {
        const sameLine = prev && Math.min(b.bottom, prev.bottom) - Math.max(b.top, prev.top) > 2;
        if (prev) text += !sameLine ? "\n" : b.left - prev.right > 2 ? " " : "";
        text += b.text;
        prev = b;
      }
      return text;
    };
    // Lone headings are left out here, or a wide one would join every column.
    const multi = rows.filter((r) => merge(r.blocks).length > 1);
    const cols = merge(multi.flatMap((r) => r.blocks));
    if (cols.length < 2) {
      // Columns that don't line up between rows: keep each row's own cells.
      const widest = Math.max(1, ...rows.map((r) => merge(r.blocks).length));
      return rows.map((r) => {
        const own = merge(r.blocks);
        return own.map((c, i) => ({
          text: join(r.blocks.filter((b) => b.left >= c.left - 1 && b.right <= c.right + 1)),
          header: false, rowspan: 1, right: false,
          colspan: i === own.length - 1 ? widest - i : 1,
        }));
      });
    }
    return rows.map((r) => {
      if (!multi.includes(r)) {
        const text = join(r.blocks);
        const heading = r.blocks.some((b) => b.owner.closest("h1,h2,h3,h4,h5,h6") || Number(getComputedStyle(b.owner).fontWeight) >= 600);
        const at = cols.findIndex((c) => r.blocks[0].left < c.right);
        if (at <= 0) return [{ text, header: heading, colspan: cols.length, rowspan: 1, right: false }];
        return cols.map((_, i) => ({ text: i === at ? text : "", header: false, colspan: 1, rowspan: 1, right: false }));
      }
      return cols.map((c) => ({
        text: join(r.blocks.filter((b) => b.left < c.right && b.right > c.left)),
        header: false, colspan: 1, rowspan: 1, right: false,
      }));
    });
  }

  function toRows(el) {
    if (el.tagName === "TABLE") return fromTable(el);
    // A wrapper with one table and nothing else in it counts as that table.
    const tables = el.querySelectorAll("table");
    if (tables.length === 1 && cellText(el) === cellText(tables[0])) return fromTable(tables[0]);
    if (el.matches('[role="table"],[role="grid"],[role="treegrid"]')) {
      const rows = fromRoles(el);
      if (rows.length) return rows;
    }
    return fromLayout(el);
  }

  const PROPS = `display flex-direction flex-wrap flex-grow flex-shrink align-items align-self justify-content
    grid-template-columns grid-column gap order color background-color font-family font-size font-weight font-style
    line-height letter-spacing text-align text-transform text-decoration-line white-space vertical-align list-style-type
    margin-top margin-right margin-bottom margin-left padding-top padding-right padding-bottom padding-left
    border-top border-right border-bottom border-left border-radius border-collapse border-spacing`.split(/\s+/);

  // A copy that keeps its look, with computed styles written onto each element.
  function toHtml(el) {
    const copy = (src) => {
      if (src.nodeType === Node.TEXT_NODE) return document.createTextNode(src.data);
      if (src.nodeType !== Node.ELEMENT_NODE || src.matches(SKIP)) return null;
      const css = getComputedStyle(src);
      if (!(src instanceof SVGElement) && src.tagName !== "BR" && !visible(src)) return null;
      if (src.matches("input,select,textarea")) {
        const span = document.createElement("span");
        span.textContent = controlText(src);
        return span;
      }
      const out = src.cloneNode(false);
      for (const a of [...out.attributes]) {
        if (/^on|^(style|class|id|href|srcset|action|formaction)$/i.test(a.name) && !(src instanceof SVGElement && a.name === "id")) out.removeAttribute(a.name);
      }
      if (src.tagName === "IMG") out.setAttribute("src", src.currentSrc || src.src);
      const style = PROPS.map((p) => `${p}:${css.getPropertyValue(p)}`);
      if (src.matches("img,svg,canvas")) style.push(`width:${css.width}`, `height:${css.height}`);
      if (src instanceof SVGElement) style.push(`fill:${css.fill}`, `stroke:${css.stroke}`);
      out.setAttribute("style", style.join(";"));
      const drawn = (which) => {
        const text = src instanceof SVGElement ? "" : drawnText(src, which);
        if (!text) return;
        const pseudo = getComputedStyle(src, which);
        const span = document.createElement("span");
        span.textContent = text;
        span.setAttribute("style", PROPS.map((p) => `${p}:${pseudo.getPropertyValue(p)}`).join(";"));
        out.append(span);
      };
      drawn("::before");
      for (const kid of src.childNodes) {
        const c = copy(kid);
        if (c) out.append(c);
      }
      drawn("::after");
      return out;
    };
    return copy(el)?.outerHTML ?? "";
  }

  globalThis.__printPickerExtract = { toRows, toHtml };
})();
