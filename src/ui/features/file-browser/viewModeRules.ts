import { createStore } from '@xstate/store'
import { z } from 'zod'
import { createAsyncStoragePersistence } from './utils/asyncStorage'
import { AsyncStorageKeys } from '@common/AsyncStorageKeys'
import { PathHelpers } from '@common/PathHelpers'
import { homeDirectory } from '@/getWindowElectron'
import { DirectoryInfo, DirectoryViewMode } from './directoryStore/DirectoryBase'
import { getListingDirectoryKey } from './directoryStore/listingDirectory'

const viewModeRuleSchema = z.enum(['list', 'grid'])

const ViewModeRulesSchema = z.record(z.string(), viewModeRuleSchema)

export type ViewModeRules = z.infer<typeof ViewModeRulesSchema>

const PATH_RULE_PREFIX = 'path:'
const LISTING_RULE_PREFIX = 'listing:'

function normalizePath(fullPath: string) {
  if (fullPath === '~' || fullPath === '~/') return homeDirectory
  const expanded = PathHelpers.expandHome(homeDirectory, fullPath)
  return expanded.length > 1 ? expanded.replace(/\/+$/, '') : expanded
}

/**
 * Key for a folder. Paths are expanded and stripped of trailing slashes so that
 * `~/Pictures`, `/Users/me/Pictures` and `/Users/me/Pictures/` are the same rule.
 */
export function pathViewModeRuleKey(fullPath: string) {
  return PATH_RULE_PREFIX + normalizePath(fullPath)
}

export function listingViewModeRuleKey(directory: Exclude<DirectoryInfo, { type: 'path' }>) {
  return LISTING_RULE_PREFIX + getListingDirectoryKey(directory)
}

export function getViewModeRuleKey(directory: DirectoryInfo) {
  return directory.type === 'path' ? pathViewModeRuleKey(directory.fullPath) : listingViewModeRuleKey(directory)
}

export function isPathViewModeRuleKey(key: string) {
  return key.startsWith(PATH_RULE_PREFIX)
}

export function viewModeRuleKeyToPath(key: string) {
  if (!isPathViewModeRuleKey(key)) return undefined
  return PathHelpers.revertExpandedHome(homeDirectory, key.slice(PATH_RULE_PREFIX.length))
}

/** Human readable name for a rule key, used by the manage dialog. */
export function viewModeRuleKeyToLabel(key: string, tagNames: Record<string, string> = {}) {
  const path = viewModeRuleKeyToPath(key)
  if (path) return path
  if (key === `${LISTING_RULE_PREFIX}recents`) return 'Recents'
  if (key.startsWith(`${LISTING_RULE_PREFIX}tag:`)) {
    const color = key.slice(`${LISTING_RULE_PREFIX}tag:`.length)
    return `Tag · ${tagNames[color] ?? color}`
  }
  return key
}

/**
 * Keys that can supply a view mode for a path, nearest first: the folder itself,
 * then each ancestor up to the root.
 */
export function getPathViewModeRuleKeys(fullPath: string): string[] {
  const keys: string[] = []
  let current = normalizePath(fullPath)
  while (current) {
    keys.push(PATH_RULE_PREFIX + current)
    const parent = PathHelpers.parent(current).path
    if (!parent || parent === current) break
    current = parent
  }
  return keys
}

export type ViewModeRuleMatch = {
  key: string
  mode: DirectoryViewMode
  /** True when the mode comes from an ancestor folder instead of this exact one. */
  inherited: boolean
}

export function findViewModeRule(directory: DirectoryInfo, rules: ViewModeRules): ViewModeRuleMatch | undefined {
  if (directory.type !== 'path') {
    const key = listingViewModeRuleKey(directory)
    const mode = rules[key]
    return mode ? { key, mode, inherited: false } : undefined
  }

  const keys = getPathViewModeRuleKeys(directory.fullPath)
  for (let i = 0; i < keys.length; i++) {
    const mode = rules[keys[i]]
    if (mode) return { key: keys[i], mode, inherited: i > 0 }
  }
  return undefined
}

const rulesPersistence = createAsyncStoragePersistence(AsyncStorageKeys.viewModeRules, ViewModeRulesSchema)

export const viewModeRulesStore = createStore({
  context: {
    rules: rulesPersistence.load({}) as ViewModeRules,
  },
  on: {
    setRule: (context, event: { key: string; mode: DirectoryViewMode }) => ({
      ...context,
      rules: {
        ...context.rules,
        [event.key]: event.mode,
      },
    }),

    clearRule: (context, event: { key: string }) => {
      if (!(event.key in context.rules)) return context
      const rules = { ...context.rules }
      delete rules[event.key]
      return { ...context, rules }
    },

    clearAllRules: context => {
      if (Object.keys(context.rules).length === 0) return context
      return { ...context, rules: {} }
    },
  },
})

viewModeRulesStore.subscribe(state => {
  rulesPersistence.save(state.context.rules)
})

export const selectViewModeRules = (state: ReturnType<typeof viewModeRulesStore.get>) => state.context.rules

export function getViewModeRules() {
  return viewModeRulesStore.get().context.rules
}

export function hasViewModeRule(key: string, rules: ViewModeRules = getViewModeRules()) {
  return rules[key] !== undefined
}

export const viewModeRulesHelpers = {
  setRule: (key: string, mode: DirectoryViewMode) => viewModeRulesStore.send({ type: 'setRule', key, mode }),
  clearRule: (key: string) => viewModeRulesStore.send({ type: 'clearRule', key }),
  clearAllRules: () => viewModeRulesStore.send({ type: 'clearAllRules' }),
}
