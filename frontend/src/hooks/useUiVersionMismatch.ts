import { useSyncExternalStore } from 'react'
import { getUiVersionMismatch, subscribeUiVersionMismatch, type UiVersionMismatch } from '@/lib/uiVersion'

export function useUiVersionMismatch(): UiVersionMismatch | null {
  return useSyncExternalStore(subscribeUiVersionMismatch, getUiVersionMismatch, () => null)
}
