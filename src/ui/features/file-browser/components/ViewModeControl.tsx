import { useSelector } from '@xstate/store/react'
import { LayoutGridIcon, ListIcon, LockIcon, LockOpenIcon } from 'lucide-react'
import { clsx } from '@/lib/functions/clsx'
import { DirectoryId } from '../directoryStore/DirectoryBase'
import {
  directoryStore,
  selectDirectory,
  selectViewMode,
  selectViewOverride,
  setViewMode,
  toggleViewModeRule,
} from '../directoryStore/directory'
import { resolveViewMode } from '../directoryStore/viewMode'
import {
  getViewModeRuleKey,
  selectViewModeRules,
  viewModeRuleKeyToPath,
  viewModeRulesStore,
} from '../viewModeRules'

/**
 * List / Grid / Lock, shown in the bottom bar for the active tab.
 *
 * Switching list or grid is temporary for this tab. The lock saves the current mode
 * as the folder's default (and covers its subfolders); unlocking removes that default.
 */
export function ViewModeControl({ directoryId }: { directoryId: DirectoryId }) {
  const directory = useSelector(directoryStore, selectDirectory(directoryId))
  const viewMode = useSelector(directoryStore, selectViewMode(directoryId))
  const override = useSelector(directoryStore, selectViewOverride(directoryId))
  const rules = useSelector(viewModeRulesStore, selectViewModeRules)

  const resolved = resolveViewMode(directory, rules)
  const locked = rules[getViewModeRuleKey(directory)] !== undefined

  const subject =
    directory.type === 'path' ? 'this folder' : directory.type === 'recents' ? 'Recents' : 'this tag'

  const inheritedFrom =
    resolved.rule?.inherited && viewModeRuleKeyToPath(resolved.rule.key)
      ? `Following ${viewModeRuleKeyToPath(resolved.rule.key)}`
      : undefined

  const lockTitle = locked
    ? `Saved for ${subject} — click to unlock`
    : override
      ? `Temporary for this tab — click to save ${viewMode} as the default`
      : `${inheritedFrom ?? 'Following the default'} — click to save ${viewMode} as the default`

  return (
    <div className="join">
      <button
        className={clsx('btn btn-xs join-item', viewMode === 'list' ? 'btn-active' : 'btn-ghost')}
        onClick={() => setViewMode('list', directoryId)}
        title="List view (this tab)"
        aria-label="List view"
        aria-pressed={viewMode === 'list'}
      >
        <ListIcon className="size-3.5" />
      </button>
      <button
        className={clsx('btn btn-xs join-item', viewMode === 'grid' ? 'btn-active' : 'btn-ghost')}
        onClick={() => setViewMode('grid', directoryId)}
        title="Grid view (this tab)"
        aria-label="Grid view"
        aria-pressed={viewMode === 'grid'}
      >
        <LayoutGridIcon className="size-3.5" />
      </button>
      <button
        className={clsx(
          'btn btn-xs join-item',
          locked ? 'btn-active text-success' : override ? 'btn-ghost text-warning' : 'btn-ghost text-base-content/50'
        )}
        onClick={() => toggleViewModeRule(directoryId)}
        title={lockTitle}
        aria-label={lockTitle}
        aria-pressed={locked}
      >
        {locked ? <LockIcon className="size-3.5" /> : <LockOpenIcon className="size-3.5" />}
      </button>
    </div>
  )
}
