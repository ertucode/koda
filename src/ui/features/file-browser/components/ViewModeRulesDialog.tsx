import { useSelector } from '@xstate/store/react'
import { LayoutGridIcon, ListIcon, TrashIcon } from 'lucide-react'
import { Dialog } from '@/lib/components/dialog'
import { Button } from '@/lib/components/button'
import { clsx } from '@/lib/functions/clsx'
import { dialogActions } from '../dialogStore'
import { selectTagConfig, tagsStore } from '../tags'
import {
  selectViewModeRules,
  viewModeRuleKeyToLabel,
  viewModeRulesHelpers,
  viewModeRulesStore,
} from '../viewModeRules'

export function ViewModeRulesDialog() {
  const rules = useSelector(viewModeRulesStore, selectViewModeRules)
  const tagConfig = useSelector(tagsStore, selectTagConfig)

  const entries = Object.entries(rules).sort(([a], [b]) =>
    viewModeRuleKeyToLabel(a, tagConfig).localeCompare(viewModeRuleKeyToLabel(b, tagConfig))
  )

  return (
    <Dialog
      title="Saved view modes"
      onClose={dialogActions.close}
      className="max-w-lg"
      footer={
        <>
          <button
            className="btn btn-sm btn-error"
            disabled={entries.length === 0}
            onClick={() => viewModeRulesHelpers.clearAllRules()}
          >
            Clear all
          </button>
          <Button onClick={dialogActions.close}>Close</Button>
        </>
      }
    >
      <p className="mb-3 text-xs text-base-content/60">
        A saved mode applies to that folder and everything inside it. Unsaved switches in a tab only last until the tab
        closes, or until you switch back to the previous mode.
      </p>
      {entries.length === 0 ? (
        <div className="py-8 text-center text-sm text-base-content/50">No saved view modes yet.</div>
      ) : (
        <ul className="flex max-h-[50vh] flex-col gap-1 overflow-y-auto">
          {entries.map(([key, mode]) => (
            <li
              key={key}
              className={clsx(
                'flex items-center gap-2 rounded px-2 py-1 text-sm',
                'hover:bg-base-content/10'
              )}
            >
              <span className="w-4 shrink-0">
                {mode === 'grid' ? (
                  <LayoutGridIcon className="size-3.5" />
                ) : (
                  <ListIcon className="size-3.5" />
                )}
              </span>
              <span className="min-w-0 flex-1 truncate" title={viewModeRuleKeyToLabel(key, tagConfig)}>
                {viewModeRuleKeyToLabel(key, tagConfig)}
              </span>
              <span className="text-xs text-base-content/50">{mode}</span>
              <button
                className="btn btn-xs btn-ghost"
                onClick={() => viewModeRulesHelpers.clearRule(key)}
                title="Remove saved mode"
                aria-label={`Remove saved mode for ${viewModeRuleKeyToLabel(key, tagConfig)}`}
              >
                <TrashIcon className="size-3.5" />
              </button>
            </li>
          ))}
        </ul>
      )}
    </Dialog>
  )
}
