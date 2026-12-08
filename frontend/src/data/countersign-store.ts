import { COUNTERSIGN_SEED } from './countersign-seed'
import type { CountersignState } from './countersign-types'

// 对照办理使用同步 localStorage 存储：同一份数据在多次打开页面之间可见，
// 每次变更都重新读取最新值再写回，避免持有旧对象覆盖别人刚写入的签字。
const STORAGE_KEY = 'patrol-notes:countersign'

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T
}

function seedState(): CountersignState {
  return clone(COUNTERSIGN_SEED)
}

function storage(): Storage | null {
  if (typeof window === 'undefined' || !window.localStorage) return null
  return window.localStorage
}

export function readCountersign(): CountersignState {
  const store = storage()
  if (!store) return seedState()
  const raw = store.getItem(STORAGE_KEY)
  if (!raw) {
    const seeded = seedState()
    store.setItem(STORAGE_KEY, JSON.stringify(seeded))
    return seeded
  }
  try {
    const parsed = JSON.parse(raw) as Partial<CountersignState>
    return {
      photos: parsed.photos ?? [],
      sheets: parsed.sheets ?? [],
      signatures: parsed.signatures ?? [],
      sessions: parsed.sessions ?? [],
      claims: parsed.claims ?? [],
      audits: parsed.audits ?? [],
      seq: parsed.seq ?? 0,
    }
  } catch {
    const seeded = seedState()
    store.setItem(STORAGE_KEY, JSON.stringify(seeded))
    return seeded
  }
}

type Listener = (state: CountersignState) => void
const listeners: Listener[] = []

export function subscribeCountersign(listener: Listener): () => void {
  listeners.push(listener)
  return () => {
    const index = listeners.indexOf(listener)
    if (index >= 0) listeners.splice(index, 1)
  }
}

function publish(state: CountersignState) {
  for (const listener of listeners.slice()) listener(clone(state))
}

/**
 * 同步读改写。fn 拿到的永远是最新落盘状态；抛错时不落盘。
 * 返回 fn 的返回值以及写回后的状态。
 */
export function mutateCountersign<T>(fn: (state: CountersignState) => T): { result: T; state: CountersignState } {
  const state = readCountersign()
  const result = fn(state)
  const store = storage()
  if (store) store.setItem(STORAGE_KEY, JSON.stringify(state))
  publish(state)
  return { result, state }
}

export function writeCountersign(state: CountersignState): void {
  const store = storage()
  if (store) store.setItem(STORAGE_KEY, JSON.stringify(state))
  publish(state)
}

export function resetCountersign(): CountersignState {
  const seeded = seedState()
  writeCountersign(seeded)
  return seeded
}

export function nextId(state: CountersignState, prefix: string): string {
  state.seq += 1
  return `${prefix}-${String(state.seq).padStart(4, '0')}`
}
