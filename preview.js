const $ = (id) => document.getElementById(id);

function cleanTable(rows, onRemoveTotal) {
  const table = document.createElement("table");
  table.className = "clean";
  // Leading all-header rows go in <thead>, which repeats on each printed page.
  const heads = Tables.headRows(rows);
  rows.forEach((row, i) => {
    const tr = (i < heads ? table.tHead ?? table.createTHead() : table.tBodies[0] ?? table.createTBody()).insertRow();
    for (const c of row) {
      const el = document.createElement(c.header ? "th" : "td");
      el.textContent = c.text;
      if (c.colspan > 1) el.colSpan = c.colspan;
      if (c.rowspan > 1) el.rowSpan = c.rowspan;
      if (c.right) el.className = "right";
      if (c.sumOf !== undefined) {
        el.classList.add("sum");
        el.title = "Click to remove this total";
        el.addEventListener("click", () => onRemoveTotal(c.sumOf));
      }
      tr.append(el);
    }
  });
  return table;
}

function sameLook(html) {
  const doc = new DOMParser().parseFromString(html, "text/html");
  doc.querySelectorAll("script,iframe,object,embed,link,meta,base,style").forEach((el) => el.remove());
  return document.importNode(doc.body, true).childNodes;
}

(async () => {
  const id = location.hash.slice(1);
  // Kept in this tab's sessionStorage so a refresh still works; gone when the tab closes.
  let data = (await chrome.storage.session.get(id))[id];
  if (data) {
    try { sessionStorage.setItem(id, JSON.stringify(data)); await chrome.storage.session.remove(id); } catch { /* too big: leave it in session storage */ }
  } else data = JSON.parse(sessionStorage.getItem(id) ?? "null");
  if (!data) { $("heading").textContent = "Nothing to print. Go back to the page and pick again."; return; }

  const canSplit = Tables.convertedColumns(data.rows).length > 0;
  const removed = new Set(); // keys of columns whose total was clicked away
  const hidden = new Set(); // keys of columns switched off
  $("split").checked = canSplit;
  $("totals").checked = canSplit; // plain tables start without totals

  let shown = data.rows; // what the clean table shows now, for the CSV
  let listed = "";
  function updateMenu(cols) {
    // Rebuilt only when the columns change, so the keyboard keeps its place in the list.
    const signature = JSON.stringify(cols);
    if (signature !== listed) {
      listed = signature;
      $("column-list").replaceChildren(...cols.map(({ key, label }) => {
        const box = document.createElement("input");
        box.type = "checkbox";
        box.dataset.key = key;
        box.addEventListener("change", () => { hidden[box.checked ? "delete" : "add"](key); render(); });
        const line = document.createElement("label");
        line.append(box, ` ${label}`);
        return line;
      }));
    }
    const count = cols.filter((c) => !hidden.has(c.key)).length;
    for (const box of $("column-list").querySelectorAll("input")) {
      box.checked = !hidden.has(box.dataset.key);
      box.disabled = box.checked && count === 1; // at least one column has to stay
    }
    $("columns").querySelector("summary").textContent = count === cols.length ? "Columns" : `Columns (${count} of ${cols.length})`;
    $("show-all").disabled = count === cols.length;
  }

  function render() {
    const clean = $("mode").value === "table";
    $("split-option").hidden = !clean || !canSplit;
    $("totals-option").hidden = !clean;
    $("columns").hidden = !clean;
    $("csv").disabled = !clean;
    $("csv").title = clean ? "" : "Switch Style to Clean table to save a CSV";
    if (!clean) { $("content").replaceChildren(...sameLook(data.html)); return; }
    const split = $("split").checked;
    const all = split ? Tables.splitCurrencies(data.rows) : data.rows;
    const cols = Tables.columns(all, split ? Tables.convertedColumns(data.rows) : []);
    if (cols.every((c) => hidden.has(c.key))) hidden.clear(); // joining CAD / USD can bring back a hidden column
    updateMenu(cols);
    const keep = cols.filter((c) => !hidden.has(c.key));
    const rows = Tables.hideColumns(all, new Set(cols.flatMap((c, x) => (hidden.has(c.key) ? [x] : []))));
    // Checked before hiding, since the word "Total" may be in a hidden column.
    const hasTotal = Tables.hasTotal(all);
    const available = !hasTotal && Tables.numberColumns(rows).length > 0;
    $("totals").disabled = !available;
    $("totals-option").classList.toggle("off", !available);
    $("totals-option").title = available ? "Click a total in the table to remove it"
      : hasTotal ? "This table already has a total" : "No columns of numbers to add up";
    shown = available && $("totals").checked ? Tables.addTotals(rows, new Set(keep.flatMap((c, x) => (removed.has(c.key) ? [x] : [])))) : rows;
    $("content").replaceChildren(cleanTable(shown, (x) => { removed.add(keep[x].key); render(); }));
  }
  const setTitle = () => { $("heading").textContent = document.title = $("title").value; };
  $("title").value = data.title;
  $("title").addEventListener("input", setTitle);
  $("mode").addEventListener("change", render);
  // Columns move when the split changes, and ticking the box again brings every total back.
  for (const id of ["split", "totals"]) $(id).addEventListener("change", () => { removed.clear(); render(); });
  $("paper").addEventListener("change", () => {
    $("page-rule").textContent = `@page { size: ${$("paper").value}; margin: 14mm; }`;
    document.querySelector("main").classList.toggle("landscape", $("paper").value === "landscape");
  });
  $("show-all").addEventListener("click", () => { hidden.clear(); render(); });
  // Close the column menu on a click elsewhere or Esc.
  document.addEventListener("click", (e) => { if (!$("columns").contains(e.target)) $("columns").open = false; });
  document.addEventListener("keydown", (e) => { if (e.key === "Escape") $("columns").open = false; });
  $("csv").addEventListener("click", () => {
    const link = document.createElement("a");
    link.href = URL.createObjectURL(new Blob([Tables.toCsv(shown)], { type: "text/csv;charset=utf-8" }));
    link.download = `${$("title").value.replace(/[\\/:*?"<>|\x00-\x1f]+/g, " ").replace(/^[\s.]+/, "").trim().slice(0, 100) || "table"}.csv`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 10000);
  });
  $("print").addEventListener("click", () => print());
  setTitle();
  render();
})();
