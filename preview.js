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

  if (!data.html) {
    const look = $("mode").querySelector('[value="look"]');
    look.disabled = true;
    look.textContent += " (table too large)";
  }

  const canSplit = Tables.convertedColumns(data.rows).length > 0;
  const removed = new Set(); // keys of columns whose total was clicked away
  const hidden = new Set(); // keys of columns switched off
  const names = new Map(); // column key -> the name typed for it
  $("split").checked = canSplit;
  $("totals").checked = canSplit; // plain tables start without totals

  let shown = data.rows; // what the clean table shows now, for the CSV and Markdown
  let listed = "";
  function updateMenu(cols) {
    // Rebuilt only when the columns change, so the keyboard keeps its place in the list.
    const signature = JSON.stringify(cols);
    if (signature !== listed) {
      listed = signature;
      $("column-list").replaceChildren(...cols.map(({ key, name, label }) => {
        const box = document.createElement("input");
        box.type = "checkbox";
        box.dataset.key = key;
        box.addEventListener("change", () => { hidden[box.checked ? "delete" : "add"](key); render(); });
        box.setAttribute("aria-label", `Show ${label}`);
        const field = document.createElement("input");
        field.type = "text";
        field.value = names.get(key) ?? name;
        field.placeholder = field.title = label;
        field.setAttribute("aria-label", `Name of ${label}`);
        field.addEventListener("input", () => {
          const typed = field.value.trim();
          if (typed && typed !== name) names.set(key, typed); else names.delete(key);
          render();
        });
        field.addEventListener("change", () => { field.value = names.get(key) ?? name; }); // cleared: back to the page's name
        const line = document.createElement("div");
        line.append(box, field);
        return line;
      }));
    }
    const count = cols.filter((c) => !hidden.has(c.key)).length;
    for (const box of $("column-list").querySelectorAll("[type=checkbox]")) {
      box.checked = !hidden.has(box.dataset.key);
      box.disabled = box.checked && count === 1; // at least one column has to stay
    }
    $("columns").querySelector("summary").textContent = count === cols.length ? "Columns" : `Columns (${count} of ${cols.length})`;
    $("show-all").disabled = count === cols.length;
  }

  const limit = Tables.MARKDOWN_LIMIT.toLocaleString("en-CA");
  function note(text = `Markdown copies up to ${limit} characters and can't keep merged cells.`, warn = false) {
    $("note").textContent = text;
    $("note").classList.toggle("warn", warn);
  }

  function render() {
    const clean = $("mode").value === "table";
    $("split-option").hidden = !clean || !canSplit;
    $("totals-option").hidden = !clean;
    $("columns").hidden = !clean;
    $("csv").disabled = !clean;
    $("csv").title = clean ? "" : "Switch Style to Clean table to save a CSV";
    $("markdown").disabled = !clean;
    $("markdown").title = clean ? "" : "Switch Style to Clean table to copy Markdown";
    $("note").hidden = !clean;
    note(); // a message about the last copy no longer matches the table
    if (!clean) { $("content").replaceChildren(...sameLook(data.html)); return; }
    const split = $("split").checked;
    const all = split ? Tables.splitCurrencies(data.rows) : data.rows;
    const cols = Tables.columns(all, split ? Tables.convertedColumns(data.rows) : []);
    if (cols.every((c) => hidden.has(c.key))) hidden.clear(); // joining CAD / USD can bring back a hidden column
    updateMenu(cols);
    const keep = cols.filter((c) => !hidden.has(c.key));
    const rows = Tables.renameColumns(
      Tables.hideColumns(all, new Set(cols.flatMap((c, x) => (hidden.has(c.key) ? [x] : [])))),
      new Map(keep.flatMap((c, x) => (names.has(c.key) ? [[x, names.get(c.key)]] : []))),
    );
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
  $("markdown").addEventListener("click", async () => {
    const { text, copied, total, totalsFit, merged } = Tables.toMarkdown(shown);
    const count = (n) => n.toLocaleString("en-CA");
    if (!copied) { note(`Nothing copied: even one row is over the ${limit}-character limit. Hide some columns or use Save CSV.`, true); return; }
    try { await navigator.clipboard.writeText(text); } catch { note("Chrome couldn't copy the table. Click the page and try again.", true); return; }
    const split = merged ? " Merged cells were split up." : "";
    if (copied < total) {
      note(`Copied only the first ${count(copied)} of ${count(total)} rows, up to the ${limit}-character limit. Hide some columns to fit more, or use Save CSV for everything.${split}`, true);
    } else note(`Copied ${count(total)} ${total === 1 ? "row" : "rows"} as Markdown.${totalsFit ? "" : " The total row didn't fit."}${split}`, !totalsFit);
  });
  $("print").addEventListener("click", () => print());
  setTitle();
  render();
})();
