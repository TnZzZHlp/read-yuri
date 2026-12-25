import type { SiteRule } from "@/types/config/site-rules"
import { dequal } from "dequal"

function mergeEdited<T extends Record<string, unknown>>(
  base: Partial<T>,
  edited: T,
  current: T,
): T {
  const merged: Record<string, unknown> = { ...current }
  const keys = new Set([...Object.keys(base), ...Object.keys(edited)])
  for (const key of keys) {
    if (!dequal(edited[key], base[key])) {
      if (key in edited) merged[key] = edited[key]
      else delete merged[key]
    }
  }
  return merged as T
}

export function mergeUserRules(
  base: readonly SiteRule[],
  edited: readonly SiteRule[],
  current: readonly SiteRule[],
): SiteRule[] {
  const baseById = new Map(base.map((rule) => [rule.id, rule]))
  const currentById = new Map(current.map((rule) => [rule.id, rule]))
  const editedIds = new Set(edited.map((rule) => rule.id))

  const merged: SiteRule[] = []
  for (const rule of edited) {
    const before = baseById.get(rule.id)
    const now = currentById.get(rule.id)
    if (now) merged.push(mergeEdited(before ?? {}, rule, now))
    else if (!dequal(rule, before)) merged.push(rule)
  }
  for (const rule of current) {
    if (!editedIds.has(rule.id) && !dequal(rule, baseById.get(rule.id))) merged.push(rule)
  }
  return merged
}
