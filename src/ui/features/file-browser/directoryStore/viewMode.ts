import { DirectoryInfo, DirectoryViewMode, DirectoryViewModeOverride } from './DirectoryBase'
import { getDefaultListingViewMode } from './listingDirectory'
import { findViewModeRule, ViewModeRuleMatch, ViewModeRules } from '../viewModeRules'

/** Used when a folder has no saved rule and no ancestor folder does either. */
export const DEFAULT_PATH_VIEW_MODE: DirectoryViewMode = 'list'

export type ResolvedViewMode = {
  mode: DirectoryViewMode
  /** Saved rule that supplied the mode, if any. */
  rule: ViewModeRuleMatch | undefined
  /** Mode used when no rule applies (Recents is grid, everything else is list). */
  fallback: DirectoryViewMode
}

/**
 * Saved rules win over the built-in defaults. For paths the nearest ancestor rule
 * applies, so locking `~/Pictures` also covers `~/Pictures/2024`.
 */
export function resolveViewMode(directory: DirectoryInfo, rules: ViewModeRules): ResolvedViewMode {
  const fallback = directory.type === 'path' ? DEFAULT_PATH_VIEW_MODE : getDefaultListingViewMode(directory)
  const rule = findViewModeRule(directory, rules)
  return { mode: rule?.mode ?? fallback, rule, fallback }
}

/** What the tab actually renders: the temporary override first, then the rules. */
export function getEffectiveViewMode(
  directory: DirectoryInfo,
  override: DirectoryViewModeOverride | undefined,
  rules: ViewModeRules
): DirectoryViewMode {
  return override?.mode ?? resolveViewMode(directory, rules).mode
}

/**
 * Switching to the mode the temporary override started from cancels it, so the
 * tab follows folder rules again.
 */
export function getViewOverrideForMode(
  override: DirectoryViewModeOverride | undefined,
  mode: DirectoryViewMode,
  currentMode: DirectoryViewMode
): DirectoryViewModeOverride | undefined {
  if (override) {
    if (override.mode === mode) return override
    if (override.prev === mode) return undefined
    return { ...override, mode }
  }
  if (mode === currentMode) return undefined
  return { mode, prev: currentMode }
}

export function toggleViewOverride(
  override: DirectoryViewModeOverride | undefined,
  currentMode: DirectoryViewMode
): DirectoryViewModeOverride | undefined {
  const next: DirectoryViewMode = currentMode === 'list' ? 'grid' : 'list'
  return getViewOverrideForMode(override, next, currentMode)
}
