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

Mounts the real `FileBrowserTable` with `N` rows and unmounts it. This measures
the list rendering path (no virtualization today). happy-dom is not a real
browser, so absolute numbers will differ, but the growth per row is comparable.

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
| Render table mount+unmount (1k rows) | ~295 ms | ~295 ms |
| Render table mount+unmount (5k rows) | ~1,450 ms | ~1,450 ms |
| Render table mount+unmount (10k rows) | ~2,940 ms | ~2,940 ms |

Takeaways:

- The native listing is ~5.5× faster than the JS listing. The remaining JS time
  is mostly building the 10k item objects, not reading metadata.
- Native flat arrays are ~5 ms for 10k entries. The JS build adds ~4.4 ms.
- Renderer data derivation is cheap; mounting thousands of rows is not. After
  the backend work, rendering is the remaining large-folder bottleneck.
- Delete itself is cheap. The refresh that follows is what feels slow, and the
  native refresh cuts the backend half from ~54 ms to ~10 ms.
