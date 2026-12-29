// Optional changes to the picked rows: CAD / USD columns and totals. No page access here.
const Tables = (() => {
  const CONVERTED = /^(≈ ?[-−–]?CA\$[\d,.]+)\u2003(.+)$/; // "≈ CA$28.68 $20.00"
  const CAD_ONLY = /^[+\-−–]?\s?CA\$\s?[\d,.]+$/;
  const USD_ONLY = /^[+\-−–]?\s?(US)?\$\s?[\d,.]+( USD)?$/;
  const AMOUNT = /^(≈ ?)?(\()?([+\-−–])?\s?([A-Z]{0,3}[$€£¥])?\s?([-−–])?((?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?)(?:(\s[A-Za-z]{1,8}|[A-Za-z]{2,8}))?(\))?$/;
  const NOT_UNITS = /^(am|pm|st|nd|rd|th|jan|feb|mar|apr|may|jun|jul|aug|sept?|oct|nov|dec|january|february|march|april|june|july|august|november|december)$/i;
  const NOT_COUNTABLE = /\b(id|no|num|number|year|date|phone|zip|postal|code|ref|reference|order|invoice|account|sku|line|row|rank|rate)\b|#/i;
  const BLANK = /^(|[-–—]|n\/?a)$/i;

  // Leading rows made only of header cells.
  function headRows(rows) {
    let n = 0;
    while (n < rows.length - 1 && (rows[n].length > 1 || rows[n].isHead) && rows[n].every((c) => c.header)) n++;
    return n;
  }

  // Each cell's real column, allowing for cells that span rows or columns.
  function grid(rows) {
    const at = new Map();
    const taken = rows.map(() => []);
    rows.forEach((row, y) => {
      let x = 0;
      for (const c of row) {
        while (taken[y][x]) x++;
        at.set(c, x);
        for (let dy = 0; dy < c.rowspan && y + dy < rows.length; dy++)
          for (let dx = 0; dx < c.colspan; dx++) taken[y + dy][x + dx] = true;
        x += c.colspan;
      }
    });
    return { at, width: Math.max(0, ...taken.map((t) => t.length)), heads: headRows(rows) };
  }

  function splitAmount(text) {
    const lines = text.split("\n");
    const i = lines.findIndex((l) => CONVERTED.test(l) || CAD_ONLY.test(l) || USD_ONLY.test(l));
    if (i < 0) return null;
    const both = lines[i].match(CONVERTED);
    if (both) return { cad: both[1], usd: lines.with(i, both[2]).join("\n") };
    return CAD_ONLY.test(lines[i]) ? { cad: text, usd: "" } : { cad: "", usd: text, unconverted: true };
  }

  // Only columns that are mainly amounts; a details list (Merchant, Date, Amount) stays as it is.
  function convertedColumns(rows, { at, width, heads } = grid(rows)) {
    const found = [];
    for (let x = 0; x < width; x++) {
      const cells = rows.slice(heads).flat().filter((c) => at.get(c) === x && c.colspan === 1 && c.text);
      if (cells.some((c) => c.text.split("\n").some((l) => CONVERTED.test(l)))
        && cells.filter((c) => splitAmount(c.text)).length * 2 >= cells.length) found.push(x);
    }
    return found;
  }

  // Converted amounts become two columns; charges already in CA$ go under CAD.
  function splitCurrencies(rows) {
    const g = grid(rows);
    const { at, width, heads } = g;
    const split = convertedColumns(rows, g);
    if (!split.length) return rows;
    const out = rows.map((row, y) => row.flatMap((c) => {
      const x = at.get(c);
      const inside = split.filter((s) => s >= x && s < x + c.colspan).length;
      if (!inside) return [c];
      if (c.colspan === 1) {
        if (y < heads && y + c.rowspan === heads) {
          return ["CAD", "USD"].map((cur) => ({ ...c, text: c.text ? `${c.text} (${cur})` : cur, right: true }));
        }
        const parts = y >= heads && splitAmount(c.text);
        if (parts) {
          return [
            { ...c, text: parts.cad, right: true, unconverted: parts.unconverted },
            { ...c, text: parts.usd, right: true },
          ];
        }
      }
      return [{ ...c, colspan: c.colspan + inside }];
    }));
    if (!heads) {
      const head = (text) => ({ text, header: true, colspan: 1, rowspan: 1, right: Boolean(text) });
      out.unshift(Array.from({ length: width }, (_, x) => (split.includes(x) ? [head("CAD"), head("USD")] : [head("")])).flat());
    }
    return out;
  }

  // What to call each column: its heading, or else its first value.
  function columns(rows, split = []) {
    const { at, width, heads } = grid(rows);
    // Keys stay the same for the other columns when CAD / USD is split or joined.
    const keys = [];
    for (let base = 0; keys.length < width; base++) keys.push(...(split.includes(base) ? [`${base}-cad`, `${base}-usd`] : [`${base}`]));
    const short = (text) => { const t = text.replace(/\s+/g, " "); return t.length > 40 ? `${t.slice(0, 39)}…` : t; };
    return keys.map((key, x) => {
      const heading = rows.slice(0, heads).flat().filter((c) => c.text && at.get(c) <= x && x < at.get(c) + c.colspan).at(-1);
      if (heading) return { key, name: heading.text.replace(/\s+/g, " "), label: short(heading.text) };
      const sample = rows.slice(heads).flat().find((c) => c.text && c.colspan === 1 && at.get(c) === x);
      return { key, name: "", label: `Column ${x + 1}${sample ? `: ${short(sample.text)}` : ""}` };
    });
  }

  function hideColumns(rows, hidden) {
    if (!hidden.size) return rows;
    const { at, heads } = grid(rows);
    return rows.map((row, y) => {
      const out = row.flatMap((c) => {
        let span = c.colspan;
        for (let x = at.get(c); x < at.get(c) + c.colspan; x++) if (hidden.has(x)) span--;
        return span ? [{ ...c, colspan: span, spanned: c.spanned || c.colspan > 1 }] : [];
      });
      out.isHead = y < heads; // still a heading row even with one column left
      return out;
    });
  }

  // New headings, as a Map of column number to name. A table without headings gets a heading row.
  function renameColumns(rows, names) {
    if (!names.size) return rows;
    const { at, width, heads } = grid(rows);
    // The page's own heading (was) still decides what can be added up.
    if (!heads) {
      const row = Array.from({ length: width }, (_, x) => ({ text: names.get(x) ?? "", was: "", header: true, colspan: 1, rowspan: 1, right: false }));
      const first = rows.flat();
      row.forEach((c, x) => { c.right = first.find((f) => at.get(f) === x && f.colspan === 1 && f.text)?.right ?? false; });
      return [Object.assign(row, { isHead: true }), ...rows];
    }
    const target = new Map(); // heading cell -> the renamed columns under it
    for (const x of names.keys()) {
      const over = rows.slice(0, heads).flat().filter((c) => at.get(c) <= x && x < at.get(c) + c.colspan);
      const cell = over.filter((c) => c.text).at(-1) ?? over.at(-1);
      if (cell) target.set(cell, [...(target.get(cell) ?? []), x]);
    }
    return rows.map((row) => Object.assign(row.flatMap((c) => {
      if (!target.has(c)) return [c];
      // A heading merged across columns is split so that each can have its own name.
      return Array.from({ length: c.colspan }, (_, i) => ({ ...c, colspan: 1, was: c.text, text: names.get(at.get(c) + i) ?? c.text }));
    }), { isHead: row.isHead, added: row.added }));
  }

  function parse(text) {
    for (const line of text.split("\n")) {
      const m = line.trim().match(AMOUNT);
      if (!m || Boolean(m[2]) !== Boolean(m[8])) continue;
      const [, about, paren, sign1, symbol = "", sign2, digits, suffix = ""] = m;
      const code = suffix.trim(); // a currency (USD) or a unit (km, hrs)
      if (NOT_UNITS.test(code)) continue; // times, rankings and dates
      const money = Boolean(symbol) || /^[A-Z]{3}$/.test(code);
      // 0042 or 4155550123 is an ID or phone number, not a quantity.
      if (!money && (/^0\d/.test(digits) || /^\d{10,}$/.test(digits))) continue;
      const value = Number(digits.replace(/,/g, ""));
      const negative = paren || /[-−–]/.test(sign1 ?? "") || sign2;
      const usd = /^(US)?\$$/.test(symbol) && (!code || code === "USD");
      return {
        value: negative ? -value : value,
        plain: (negative ? "-" : "") + digits.replace(/,/g, ""),
        places: digits.split(".")[1]?.length ?? 0,
        symbol: usd ? "$" : symbol, code: usd ? "" : code, money, about: Boolean(about),
      };
    }
    return null;
  }

  const isTotal = (row) => /^(sub-?|grand )?totals?:?$/i.test(row.find((c) => c.text)?.text ?? "");
  const hasTotal = (rows) => rows.some(isTotal);

  const sameUnit = (a, b) => a.symbol === b.symbol
    && a.code.toLowerCase().replace(/s$/, "") === b.code.toLowerCase().replace(/s$/, ""); // 1 day, 2 days

  // Columns where every filled cell is a number, all in the same currency or unit if they have one.
  function numberColumns(rows, { at, width, heads } = grid(rows)) {
    const found = [];
    for (let x = 0; x < width; x++) {
      const cells = rows.slice(heads).flat().filter((c) => at.get(c) === x && c.colspan === 1 && !c.spanned); // not a heading across the table
      const filled = cells.filter((c) => !BLANK.test(c.text));
      const amounts = filled.map((c) => parse(c.text));
      if (!amounts.length || amounts.includes(null)) continue;
      const [first] = amounts;
      if (amounts.some((a) => !sameUnit(a, first))) continue;
      if (!first.money) {
        const title = rows.slice(0, heads).flat().filter((c) => at.get(c) === x).map((c) => c.was ?? c.text).join(" ");
        if (NOT_COUNTABLE.test(title)) continue;
        if (filled.every((c) => /^(19|20)\d\d$/.test(c.text))) continue; // years
      }
      // Whole units of the smallest decimal place, so cents add up exactly.
      const places = Math.max(...amounts.map((a) => a.places));
      const sum = amounts.reduce((n, a) => n + Math.round(a.value * 10 ** places), 0);
      const unit = amounts.map((a) => a.code).sort((a, b) => b.length - a.length)[0];
      const digits = (Math.abs(sum) / 10 ** places).toLocaleString("en-CA", { minimumFractionDigits: places, maximumFractionDigits: places });
      found.push({
        x,
        unit: first.symbol || unit,
        about: amounts.some((a) => a.about),
        text: `${amounts.some((a) => a.about) ? "≈ " : ""}${sum < 0 ? "-" : ""}${first.symbol}${digits}${unit && ` ${unit}`}`,
        right: filled.some((c) => c.right),
        unconverted: cells.filter((c) => c.unconverted).length,
      });
    }
    return found;
  }

  function addTotals(rows, removed = new Set()) {
    const g = grid(rows);
    const sums = numberColumns(rows, g).filter((s) => !removed.has(s.x));
    if (!sums.length) return rows;
    const blank = { text: "", header: true, colspan: 1, rowspan: 1, right: false };
    const added = (cells) => Object.assign(cells, { added: true }); // not one of the page's own rows
    const row = added(Array.from({ length: g.width }, (_, x) => {
      const sum = sums.find((s) => s.x === x);
      return sum ? { ...blank, text: sum.text, right: sum.right, sumOf: x } : { ...blank };
    }));
    const missing = sums.reduce((n, s) => n + s.unconverted, 0);
    const label = "Total" + (missing ? `\n(CAD leaves out ${missing} USD ${missing === 1 ? "amount" : "amounts"} with no conversion)` : "");
    if (row[0].sumOf === undefined) {
      row[0].text = label;
      return [...rows, row];
    }
    // The first column has a total of its own, so the label gets its own line.
    return [...rows, added([{ ...blank, text: label, colspan: g.width, spanned: true }]), row];
  }

  // What the preview shows, as CSV. Number columns become plain numbers a spreadsheet can add up,
  // with their unit moved to the heading; without a heading, units stay in the cells.
  function toCsv(rows) {
    const g = grid(rows);
    const numbers = new Map(numberColumns(rows, g).filter((n) => g.heads || !n.unit).map((n) => [n.x, n]));
    const lines = rows.map((row, y) => {
      const line = Array(g.width).fill("");
      for (const c of row) {
        const x = g.at.get(c);
        let text = c.text.replace(/\n/g, ", ").replace(/\u2003/g, " ");
        const n = c.colspan === 1 && !c.spanned && numbers.get(x);
        if (n && y >= g.heads) {
          const amount = c.text.includes("\n") ? null : parse(c.text);
          if (amount) { line[x] = amount.plain; continue; }
        } else if (n && y + c.rowspan === g.heads) {
          if (n.unit && !/\b(CAD|USD)\b/.test(text)) text = `${text} (${n.unit})`.trim();
          if (n.about) text += " (some estimated)";
        }
        // A page could plant text that a spreadsheet would run as a formula; a leading ' stops that.
        if (/^[=+\-@\t]./.test(text) && !/^[+-][\d\s().,-]*$/.test(text) && !parse(text)) text = `'${text}`;
        line[x] = text;
      }
      return line.map((v) => (/[",\r\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v)).join(",");
    });
    return `\ufeff${lines.join("\r\n")}\r\n`; // the mark at the start makes Excel read accents and symbols correctly
  }

  // GitHub's limit for one comment. The clipboard has no fixed limit of its own.
  const MARKDOWN_LIMIT = 65536;

  // Characters Markdown would act on. An underscore inside a word is safe, so file_name stays readable.
  const escapeMarkdown = (text) => text.replace(/[\\`*[\]<|~]|(?<![\p{L}\p{N}])_|_(?![\p{L}\p{N}])|&(?=#?\w+;)/gu, "\\$&")
    .replace(/\u2003/g, " ").replace(/\s*\n\s*/g, "<br>").trim();

  // What the preview shows, as a Markdown table. Markdown has one heading row and no merged cells, so
  // heading rows are joined and a merged cell's text goes in its first cell. Stops at the last whole row that fits.
  function toMarkdown(rows, limit = MARKDOWN_LIMIT) {
    const { at, width, heads } = grid(rows);
    const line = (cells) => `| ${cells.join(" | ")} |\n`;
    const across = Array.from({ length: width }, (_, x) => x);
    const headings = across.map((x) => rows.slice(0, heads).flat()
      .filter((c) => c.text && at.get(c) <= x && x < at.get(c) + c.colspan).map((c) => escapeMarkdown(c.text)).join(" / "));
    const body = rows.slice(heads).filter((row) => !row.added);
    const right = across.map((x) => {
      const cells = body.flat().filter((c) => at.get(c) === x && c.colspan === 1 && c.text);
      return cells.length > 0 && cells.filter((c) => c.right).length * 2 > cells.length;
    });
    let text = line(headings) + line(right.map((r) => (r ? "---:" : "---")));
    const toLine = (row) => {
      const cells = Array(width).fill("");
      for (const c of row) cells[at.get(c)] = escapeMarkdown(c.text);
      return line(cells);
    };
    let copied = 0;
    for (const row of body) {
      const next = toLine(row);
      if (text.length + next.length > limit) break;
      text += next;
      copied++;
    }
    // Totals cover every row, so they'd be wrong under a cut table.
    const totals = rows.filter((row) => row.added).map(toLine).join("");
    const totalsFit = copied === body.length && text.length + totals.length <= limit;
    if (totalsFit) text += totals;
    const merged = rows.some((row) => !row.added && row.some((c) => c.colspan > 1 || c.rowspan > 1));
    return { text, copied, total: body.length, totalsFit, merged };
  }

  return { MARKDOWN_LIMIT, headRows, toCsv, toMarkdown, columns, hideColumns, renameColumns, convertedColumns, splitCurrencies, numberColumns, hasTotal, addTotals };
})();
