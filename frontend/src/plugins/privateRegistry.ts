import type { ComponentType } from 'react'
import type { LotteryType } from '../types'

export interface PrivatePluginViewProps {
  mode: LotteryType
  defaultBudget: number
  refreshToken: number
}

export interface PrivateUiPlugin {
  id: string
  navLabel: string
  shortLabel: string
  settingTitle: string
  settingDescription: string
  Component: ComponentType<PrivatePluginViewProps>
}

const modules = import.meta.glob<{ default: PrivateUiPlugin }>(
  '../private_plugins/*.plugin.tsx',
  { eager: true },
)

export const PRIVATE_UI_PLUGINS: PrivateUiPlugin[] = Object.values(modules)
  .map((m) => m.default)
  .filter(Boolean)

export function getPrivateUiPlugin(id: string): PrivateUiPlugin | undefined {
  return PRIVATE_UI_PLUGINS.find((p) => p.id === id)
}
