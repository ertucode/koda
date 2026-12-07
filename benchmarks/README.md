# Large-folder benchmarks

Benchmarks for the slow paths around big folders: opening a folder, deleting an
item, and refreshing/reloading the view afterwards. They are split by process
so a regression points at the right layer.

## Running

```bash
# everything, one suite at a time (recommended for stable numbers)
npm run bench

# single suites
npm run bench:backend    # Electron main process, real files on disk
npm run bench:frontend   # renderer data flow, mocked IPC
npm run bench:render     # mounts the real file table
```

The backend suite builds the macOS native addon first (`npm run build:native`,
also run automatically by `npm run bench:backend`). Native benchmarks show as
skipped if the addon is unavailable; the rest still runs.

Sizes default to `1,000`, `5,000` and `10,000` entries. Override with:

```bash
KODA_BENCH_SIZES=10000 npm run bench:backend
KODA_BENCH_SIZES=50000 npm run bench:backend
```

`npm run bench` runs the suites one after another; use the individual scripts
when iterating on one layer. Avoid passing several bench files to a single
`vitest bench` invocation while comparing numbers: Vitest may run files in
parallel, which adds CPU/disk noise.

## What is measured

### `backend.bench.ts` (node, real filesystem)

| Benchmark | App code |
| --- | --- |
| `list N entries` | `getFilesAndFoldersInDirectory` — the JavaScript listing |
| `native flat + build N entries` | `getFilesAndFoldersInDirectoryNative` — `getattrlistbulk` + JS item build |
| `native flat only` | the native addon call without building item objects |
| `fs.readdir only` | baseline, shows how much is `readdir` vs per-entry work |
| `fs.readdir + fs.stat every entry` | baseline for the stat cost |
| `toLocaleString('tr-TR') per item` | the per-item date formatting the JS listing used to do |
| `shared Intl.DateTimeFormat.format` | cached date formatting |
| `permanent delete + relist` | `deleteFiles` followed by a JS refresh |
| `trash delete + relist` | `deleteFilesSafe` followed by a JS refresh |
| `delete + native relist` | delete followed by the native listing |

The suite creates temp directories under the OS temp folder and removes them
afterwards. Each delete iteration removes a different pre-created file, so the
delete and the following refresh both do real work every time.

### `frontend.bench.ts` (happy-dom, mocked `window.electron`)

| Benchmark | App code |
| --- | --- |
| `filter + sort N items` | `DirectoryDataFromSettings.getDirectoryData` |
| `set data + derive + vim buffer` | `directoryStore.send({ type: 'setDirectoryData' })` and its subscriptions |
| `load folder over IPC` | `directoryHelpers.reload` from IPC payload to visible rows |
| `reload after delete` | the reload triggered by the task subscription |
| `contents equality check on window focus` | `areDirectoryContentsEqual` (used by `reloadIfChanged`) |
| `optimistic update + delete IPC` | `directoryHelpers.handleDelete` |
| `derived rows` | visible row derivation after new data arrives |

The fake IPC returns fresh objects on every call, like Electron's structured
clone, so caching does not accidentally make a benchmark look fast.

### `render.bench.tsx` (happy-dom)

Mounts the real `FileBrowserTable` with `N` rows in both list and grid view.
Both are windowed, so only visible rows plus overscan are mounted regardless of
`N`; mount time should stay roughly constant. happy-dom has no layout, so the
benchmark gives the scroll container a 1200×800 viewport and a large
`scrollHeight`; without that the virtualizers would render only their fallback
window. Separate benchmarks shift the visible list/grid window to measure the
per-scroll update and move the cursor one item at a time to measure selection
updates. The real PDF thumbnail and image-thumbnail IPC are mocked because
happy-dom cannot run them. happy-dom is not a real browser, so absolute numbers
will differ, but the scaling is comparable.

## Client-side windowing

The list view is virtualized with fixed 25.5px rows. `useVirtualRows` tracks the
scroll container and returns the visible range plus overscan; top and bottom
spacer rows keep the real scrollbar height. `useTable` only builds cell React
elements for that range, while the full `filteredDirectoryData` array stays
available for selection, context menus, Vim and keyboard handling.

The grid view uses the same idea with `useVirtualGrid`. It measures the content
width to match CSS `repeat(auto-fill, minmax(200px, 1fr))`, windows whole grid
rows, and puts spacer divs above/below the mounted rows. Offscreen thumbnails
are no longer mounted or loaded. The thumbnail subtree is memoized so cursor
moves only repaint the old/new cards, and PDF/spreadsheet previews wait until
the item is actually visible instead of loading in the overscan rows.

Things that used to assume every item was in the DOM now have geometry paths:

- Drag-to-select and empty-space clicks compute the item index from the mouse
  position, row height and (for grid) column width instead of scanning mounted
  `[data-list-item]` nodes.
- `scrollRowIntoViewIfNeeded` scrolls by index instead of looking up an element.
- `TableItemFinder` finds mounted items by `data-index`; the cursor item is
  always kept in the mounted window by the scroll helper.
- Grid keyboard navigation and rectangular drag selection read the column count
  from `data-grid-columns`, so they do not depend on mounted items.

Zebra striping is driven by `data-zebra` rather than `nth-child`, because spacer
rows would otherwise flip the parity.

## Image thumbnails

Grid image cards no longer load full-resolution files in the renderer. The main
process generates a ~400px preview with `nativeImage.createThumbnailFromPath`
(QuickLook on macOS), and the renderer caches it in IndexedDB by path and
modified timestamp. Previews are only requested for cards that actually become
visible, so scrolling or holding an arrow key through a photo folder does not
decode full phone photos on the UI thread.

The full-size preview pane updates immediately when the selection changes, and
its cache key is the file's mtime rather than the current time, so revisiting a
file reuses the cached preview instead of reloading it.

## Native addon

`native/listdir` is a macOS-only N-API addon that lists a directory with
`getattrlistbulk(2)`. It returns flat arrays (`names`, `offsets`, `types`,
`sizes`, `mtimes`, `modes`) and the JS side builds the item objects. Building
the objects through N-API is slower, and flat arrays are also a much smaller IPC
payload.

```bash
npm run build:native
```

This writes `native/listdir/build/Release/listdir.node` and copies it to
`dist-electron/native/listdir.node` for packaging. `asarUnpack` is configured
for the `.node` file.

`getFilesAndFoldersInDirectoryNative` uses the addon when available and falls
back to the JS listing when it is not, when the volume rejects
`getattrlistbulk`, when an entry cannot be read, or when it sees a symlink
(`getattrlistbulk` is lstat-like, while the app follows symlinks with
`fs.stat`). The main process IPC handler uses this wrapper.

## Baseline (Apple silicon, `KODA_BENCH_SIZES` defaults)

Current numbers. Treat them as a relative baseline, not as absolute targets.

| Scenario | JS backend | Native backend |
| --- | ---: | ---: |
| Backend list 1,000 entries | ~5 ms | **~0.9 ms** |
| Backend list 5,000 entries | ~27 ms | **~4.4 ms** |
| Backend list 10,000 entries | ~52 ms | **~9–10 ms** |
| Backend native flat only (10k) | — | ~5–6 ms |
| Backend `fs.readdir` only (10k) | ~4.8 ms | — |
| Backend `readdir` + `stat` every entry (10k) | ~41 ms | — |
| Backend per-item `toLocaleString` (10k) | ~254 ms | — |
| Backend shared `Intl.DateTimeFormat` (10k) | ~6 ms | — |
| Backend trash delete + relist (10k) | ~54 ms | **~9–11 ms** |
| Frontend filter + sort (10k) | ~0.6 ms | ~0.6 ms |
| Frontend open folder, mocked IPC (10k) | ~2–5 ms | ~2–5 ms |
| Frontend delete optimistic update (10k) | ~1.0 ms | ~1.0 ms |
| Frontend focus equality check (10k) | ~0.9 ms | ~0.9 ms |
| Render list mount+unmount (1k rows) | ~25–30 ms | ~25–30 ms |
| Render list mount+unmount (5k rows) | ~18–25 ms | ~18–25 ms |
| Render list mount+unmount (10k rows) | ~16–20 ms | ~16–20 ms |
| Render list window shift (10k rows) | ~5 ms | ~5 ms |
| Render grid mount+unmount (1k rows) | ~5–6 ms | ~5–6 ms |
| Render grid mount+unmount (5k rows) | ~5–7 ms | ~5–7 ms |
| Render grid mount+unmount (10k rows) | ~5–8 ms | ~5–8 ms |
| Render grid window shift (10k rows) | ~1–2 ms | ~1–2 ms |
| Render list cursor move (10k rows) | ~0.3 ms | ~0.3 ms |
| Render grid cursor move (10k rows) | ~0.25 ms | ~0.25 ms |

Takeaways:

- The native listing is ~5.5× faster than the JS listing. The remaining JS time
  is mostly building the 10k item objects, not reading metadata.
- Native flat arrays are ~5 ms for 10k entries. The JS build adds ~4.4 ms.
- Renderer data derivation is cheap, and both list and grid mounting are now
  flat: only the visible window (~45–60 list rows, or enough grid rows to fill
  the viewport) is mounted no matter how many entries the folder has. The
  differences between the 1k/5k/10k numbers are sampling noise.
- Grid mounts are cheaper than list mounts in this benchmark because the grid
  window contains fewer React components per entry; real thumbnails add async
  work, but only for visible items now.
- Moving the cursor only re-renders the old/new cursor item (plus newly mounted
  rows when scrolling), and the grid thumbnail subtree is memoized. Selection
  updates are well under a millisecond in both views.
- Delete itself is cheap. The refresh that follows now only renders the visible
  window, and the native refresh cuts the backend half from ~54 ms to ~10 ms.
