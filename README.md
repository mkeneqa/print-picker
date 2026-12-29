# Print Picker

A Chrome extension that prints just the table you want from a web page, or saves it as a CSV file. It also works on lists and layouts that only look like tables.

![Picking a table on a page: the table is highlighted in blue, with the keyboard shortcuts along the bottom](docs/pick.png)

![The print preview, with the SKU column hidden and a total row added](docs/preview.png)

## Install

Print Picker isn't in the Chrome Web Store, so you load it from a folder:

1. Download this repository (**Code > Download ZIP**) and unzip it, or clone it.
2. Open `chrome://extensions` and turn on **Developer mode** (top right).
3. Click **Load unpacked** and choose the folder that contains `manifest.json`.
4. Pin Print Picker from the puzzle-piece menu.

To update, replace the files and click the reload arrow on Print Picker in `chrome://extensions`.

## Use

1. Open a page and click the Print Picker icon, or press Alt+Shift+P (Option+Shift+P on a Mac).
2. Point at what you want. Press `↑` to select something bigger or `↓` for something smaller.
3. Click, or press Enter, to open the preview. Esc cancels.
4. Adjust the preview, then click **Print** or **Save CSV**.

## Preview options

| Option | What it does |
|---|---|
| **Title** | The heading on the page, and the CSV file's name. Clear it to print without a heading. |
| **Style** | **Clean table** prints a plain table. **Same look as the page** keeps the original styling. |
| **Paper** | Portrait or landscape. |
| **Columns** | Shows or hides each column. Hidden columns are left out of the print, the totals and the CSV. |
| **Total the number columns** | Adds a total row for plain numbers, money, and numbers with a unit, such as `12 km`. Click a total to remove just that one. |

Columns, totals and Save CSV work with **Clean table** only.

Totals skip columns that mix currencies or units, and columns that look like IDs, years or phone numbers. Without a heading, a short ID number looks like any other number, so check the totals before you rely on them.

### CSV files

The CSV contains what the clean table shows. Under a heading, number columns are saved as plain numbers so a spreadsheet can add them up, with the unit moved to the heading: `€0.10` becomes `0.10` under `Price (€)`. Text that a spreadsheet could run as a formula gets a leading `'`.

### CAD and USD columns

Some extensions add a converted amount beside a price, such as `≈ CA$28.68` drawn before `$20.00` with CSS. When Print Picker finds a column like that, it offers to split it into CAD and USD columns, with totals on. The CAD total covers every charge, and the USD total covers only the USD charges.

## Limits

- Only what's loaded on the page is included, so scroll to the end of long lists first.
- Content inside an embedded frame can't be picked.
- Chrome doesn't allow extensions on some pages, such as `chrome://` pages and the Chrome Web Store.

## Privacy

- Print Picker can read a page only after you click its icon or use its shortcut there.
- What you pick is kept in the browser's temporary storage for the preview. It isn't sent to a server, and there is no tracking.
- With **Same look as the page**, the preview may load the page's images again from their original address.

| Permission | Why it's needed |
|---|---|
| `activeTab` | To read the current page when you click the icon |
| `scripting` | To run the picker on that page |
| `storage` | To pass what you picked to the preview |

## Development

It's plain JavaScript with no build step or dependencies. After changing a file, click the reload arrow in `chrome://extensions`.

| File | Purpose |
|---|---|
| `background.js` | Starts the picker and opens the preview |
| `picker.js` | Highlighting, mouse and keyboard |
| `extract.js` | Turns the picked element into rows |
| `tables.js` | Columns, totals, CAD / USD split and CSV |
| `preview.html`, `preview.css`, `preview.js` | The print preview |

## License

[MIT](LICENSE)
