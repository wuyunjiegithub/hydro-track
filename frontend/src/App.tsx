import { useCallback, useEffect, useState } from 'react'
import {
  Boxes,
  Compass,
  Cpu,
  History,
  Orbit,
  RefreshCw,
  Settings,
  Shield,
  Wallet,
} from 'lucide-react'
import {
  fetchLatestDraws,
  fetchSyncLogs,
  fetchSystemStatus,
  triggerSync,
  updateSettings,
} from './api'
import { SettingsDrawer } from './components/SettingsDrawer'
import { getPrivateUiPlugin, PRIVATE_UI_PLUGINS } from './plugins/privateRegistry'
import type { AppSettings, DrawItem, LotteryType, NavTab, SyncLogItem, SystemStatus } from './types'
import { usePersistedState } from './utils/usePersistedState'
import { ArchiveView } from './views/ArchiveView'
import { ArenaView } from './views/ArenaView'
import { BudgetView } from './views/BudgetView'
import { OverviewView } from './views/OverviewView'
import { StatsLabView } from './views/StatsLabView'

const DEFAULT_SETTINGS: AppSettings = {
  enable_private_plugins: false,
  enable_3d_effects: true,
  default_budget: 20,
  default_window: 100,
  auto_sync_on_startup: true,
}

export default function App() {
  const [mode, setMode] = usePersistedState<LotteryType>('lottolab.mode', 'ssq')
  const [activeTab, setActiveTab] = usePersistedState<NavTab>('lottolab.activeTab', 'overview')
  const [status, setStatus] = useState<SystemStatus | null>(null)
  const [settings, setSettings] = useState<AppSettings>(DEFAULT_SETTINGS)
  const [recentDraws, setRecentDraws] = useState<DrawItem[]>([])
  const [syncLogs, setSyncLogs] = useState<SyncLogItem[]>([])
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [manualSyncing, setManualSyncing] = useState(false)
  const [toast, setToast] = useState<string | null>(null)
  const [refreshToken, setRefreshToken] = useState(0)
  const [handoffStrategy, setHandoffStrategy] = useState<{ id: string; ts: number } | null>(null)

  const showToast = (msg: string) => {
    setToast(msg)
    window.setTimeout(() => {
      setToast((curr) => (curr === msg ? null : curr))
    }, 3500)
  }

  const loadAll = useCallback(
    async (targetMode: LotteryType) => {
      try {
        const [sys, latestRes, logs] = await Promise.all([
          fetchSystemStatus(),
          fetchLatestDraws(targetMode, 10),
          fetchSyncLogs(undefined, 16),
        ])
        setStatus(sys)
        setSettings({ ...DEFAULT_SETTINGS, ...sys.settings })
        setRecentDraws(latestRes.items)
        setSyncLogs(logs)
      } catch (err) {
        console.error('Failed to load observatory state:', err)
      }
    },
    [],
  )

  useEffect(() => {
    loadAll(mode)
  }, [mode, loadAll])

  // Poll gently while backend startup sync is running so UI updates automatically once finished
  const backendSyncing = Boolean(status?.sync_runtime.is_syncing)
  useEffect(() => {
    if (!backendSyncing) return
    const timer = window.setInterval(() => {
      loadAll(mode)
    }, 2000)
    return () => window.clearInterval(timer)
  }, [backendSyncing, mode, loadAll])

  const hasPrivatePlugins = PRIVATE_UI_PLUGINS.length > 0
  const privateActive = hasPrivatePlugins && settings.enable_private_plugins

  // Migrate legacy unprefixed plugin tab IDs (e.g. old localStorage value) and guard against blank tabs
  useEffect(() => {
    const coreTabs = new Set(['overview', 'archive', 'lab', 'arena', 'budget'])
    if (coreTabs.has(activeTab)) return

    const legacyPlugin = PRIVATE_UI_PLUGINS.find((p) => p.id === activeTab)
    if (legacyPlugin) {
      if (!status) return
      setActiveTab(privateActive ? (`plugin:${legacyPlugin.id}` as NavTab) : 'overview')
      return
    }

    if (!status) return
    if (activeTab.startsWith('plugin:')) {
      const pid = activeTab.slice('plugin:'.length)
      if (!privateActive || !getPrivateUiPlugin(pid)) {
        setActiveTab('overview')
      }
      return
    }

    // Any unknown persisted tab ID falls back safely to overview instead of rendering blank
    setActiveTab('overview')
  }, [status, privateActive, activeTab, setActiveTab])

  const handleUseStrategyInBudget = (strategyId: string, strategyName: string) => {
    setHandoffStrategy({ id: strategyId, ts: Date.now() })
    setActiveTab('budget')
    showToast(`已带入「${strategyName}」进入推演与配票！`)
  }

  const isSyncing = manualSyncing || backendSyncing

  const handleTriggerSync = async (
    target: 'all' | LotteryType,
    syncMode: 'incremental' | 'full' = 'incremental',
  ) => {
    setManualSyncing(true)
    try {
      const res = await triggerSync(target, syncMode)
      await loadAll(mode)
      setRefreshToken((n) => n + 1)
      const summaries = Object.entries(res.results).map(
        ([k, v]) => `${k === 'ssq' ? '双色球' : '大乐透'}: ${v.message}`,
      )
      showToast(summaries.join(' ｜ '))
    } catch (err) {
      showToast(`刷新失败：${err instanceof Error ? err.message : '网络异常'}`)
    } finally {
      setManualSyncing(false)
    }
  }

  const handleUpdateSettings = async (patch: Partial<AppSettings>) => {
    const res = await updateSettings(patch)
    setSettings({ ...DEFAULT_SETTINGS, ...res.values })
    if ('enable_private_plugins' in patch) {
      showToast(
        patch.enable_private_plugins
          ? '已开启本地私有扩展策略模块'
          : '已隐藏本地私有扩展策略模块',
      )
    }
  }

  const navItems: { id: NavTab; label: string; shortLabel: string; icon: typeof Compass; personal?: boolean }[] = [
    { id: 'overview', label: '总览驾驶舱', shortLabel: '总览', icon: Compass },
    { id: 'archive', label: '历史档案', shortLabel: '历史', icon: History },
    { id: 'lab', label: '统计与 3D', shortLabel: '统计', icon: Boxes },
    { id: 'arena', label: '算法擂台', shortLabel: '擂台', icon: Cpu },
    { id: 'budget', label: '推演与配票', shortLabel: '配票', icon: Wallet },
    ...(privateActive
      ? PRIVATE_UI_PLUGINS.map((p) => ({
          id: `plugin:${p.id}` as NavTab,
          label: p.navLabel,
          shortLabel: p.shortLabel,
          icon: Shield,
          personal: true,
        }))
      : []),
  ]

  const lockArenaViewport = activeTab === 'arena'

  return (
    <div
      data-mode={mode}
      className={`space-backdrop text-slate-100 ${
        lockArenaViewport ? 'min-h-screen lg:h-screen lg:overflow-hidden' : 'min-h-screen'
      }`}
    >
      <div
        className={`orbital-grid pb-20 md:pb-8 ${
          lockArenaViewport
            ? 'min-h-screen lg:flex lg:h-full lg:flex-col lg:overflow-hidden lg:pb-0'
            : 'min-h-screen'
        }`}
      >
        {/* Top Observatory Command Bar (PC-first, responsive mobile) */}
        <header className="sticky top-0 z-30 shrink-0 border-b border-slate-800/80 bg-[#050811]/80 backdrop-blur-xl">
          <div className="mx-auto flex max-w-[1440px] items-center justify-between gap-3 px-4 py-3 sm:px-6">
            {/* Brand + Dual Mode Capsule */}
            <div className="flex items-center gap-3 sm:gap-5">
              <div className="flex items-center gap-2.5">
                <div
                  className={`flex h-9 w-9 items-center justify-center rounded-xl border ${
                    mode === 'ssq'
                      ? 'border-rose-500/40 bg-rose-500/15 text-rose-300 shadow-[0_0_20px_-4px_rgba(244,63,94,0.6)]'
                      : 'border-blue-500/40 bg-blue-500/15 text-blue-300 shadow-[0_0_20px_-4px_rgba(59,130,246,0.6)]'
                  }`}
                >
                  <Orbit className="h-5 w-5" />
                </div>
                <div className="hidden sm:block">
                  <div className="text-sm font-bold tracking-wide text-white">彩数观测站</div>
                  <div className="font-mono text-[10px] tracking-widest text-slate-400">
                    LOTTOLAB · OBSERVATORY
                  </div>
                </div>
              </div>

              {/* SSQ / DLT Mode Switcher */}
              <div className="flex items-center rounded-full border border-slate-700/80 bg-slate-900/90 p-1">
                <button
                  onClick={() => setMode('ssq')}
                  className={`rounded-full px-3 py-1 text-xs font-semibold transition sm:px-3.5 ${
                    mode === 'ssq'
                      ? 'bg-gradient-to-r from-rose-600 to-rose-500 text-white shadow-md shadow-rose-500/30'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  双色球
                </button>
                <button
                  onClick={() => setMode('dlt')}
                  className={`rounded-full px-3 py-1 text-xs font-semibold transition sm:px-3.5 ${
                    mode === 'dlt'
                      ? 'bg-gradient-to-r from-blue-600 to-amber-500 text-white shadow-md shadow-blue-500/30'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  大乐透
                </button>
              </div>
            </div>

            {/* PC Primary Navigation */}
            <nav className="hidden items-center gap-1 rounded-full border border-slate-800 bg-slate-950/60 p-1 md:flex">
              {navItems.map((item) => {
                const Icon = item.icon
                const active = activeTab === item.id
                return (
                  <button
                    key={item.id}
                    onClick={() => setActiveTab(item.id)}
                    className={`inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-medium transition ${
                      active
                        ? item.personal
                          ? 'bg-violet-500/25 text-violet-100 ring-1 ring-violet-400/50'
                          : 'bg-slate-800 text-white shadow-sm ring-1 ring-slate-600/70'
                        : item.personal
                          ? 'text-violet-300/80 hover:bg-violet-500/10 hover:text-violet-200'
                          : 'text-slate-400 hover:bg-slate-800/50 hover:text-slate-200'
                    }`}
                  >
                    <Icon className="h-3.5 w-3.5" />
                    <span>{item.label}</span>
                  </button>
                )
              })}
            </nav>

            {/* Right Controls: Sync + Settings */}
            <div className="flex items-center gap-2">
              <button
                disabled={isSyncing}
                onClick={() => handleTriggerSync('all', 'incremental')}
                title="手动增量刷新双色球与大乐透"
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700/80 bg-slate-900/90 px-3 py-1.5 text-xs font-medium text-slate-200 transition hover:border-cyan-500/50 hover:text-cyan-200 disabled:opacity-50"
              >
                <RefreshCw className={`h-3.5 w-3.5 text-cyan-400 ${isSyncing ? 'animate-spin' : ''}`} />
                <span className="hidden sm:inline">{isSyncing ? '同步中' : '手动刷新'}</span>
              </button>

              <button
                onClick={() => setSettingsOpen(true)}
                title="观测站设置"
                className={`inline-flex items-center justify-center rounded-xl border p-2 transition ${
                  privateActive
                    ? 'border-violet-500/45 bg-violet-500/15 text-violet-200 hover:bg-violet-500/25'
                    : 'border-slate-700/80 bg-slate-900/90 text-slate-300 hover:border-slate-500 hover:text-white'
                }`}
              >
                <Settings className="h-4 w-4" />
              </button>
            </div>
          </div>
        </header>

        {/* Main Viewport */}
        <main
          className={`mx-auto w-full max-w-[1440px] px-4 sm:px-6 ${
            lockArenaViewport
              ? 'py-4 lg:flex lg:min-h-0 lg:flex-1 lg:flex-col lg:overflow-hidden lg:py-3.5'
              : 'py-6'
          }`}
        >
          {activeTab === 'overview' && (
            <OverviewView
              mode={mode}
              status={status}
              recentDraws={recentDraws}
              syncLogs={syncLogs}
              isSyncing={isSyncing}
              onTriggerSync={handleTriggerSync}
              onNavigate={setActiveTab}
            />
          )}
          {activeTab === 'archive' && <ArchiveView mode={mode} refreshToken={refreshToken} />}
          {activeTab === 'lab' && (
            <StatsLabView
              mode={mode}
              defaultWindow={settings.default_window}
              enable3d={settings.enable_3d_effects}
              refreshToken={refreshToken}
            />
          )}
          {activeTab === 'arena' && (
            <ArenaView
              mode={mode}
              defaultBudget={settings.default_budget}
              enablePrivatePlugins={privateActive}
              refreshToken={refreshToken}
              onUseStrategyInBudget={handleUseStrategyInBudget}
            />
          )}
          {privateActive &&
            activeTab.startsWith('plugin:') &&
            (() => {
              const plug = getPrivateUiPlugin(activeTab.slice('plugin:'.length))
              if (!plug) return null
              const PluginComp = plug.Component
              return (
                <PluginComp
                  mode={mode}
                  defaultBudget={settings.default_budget}
                  refreshToken={refreshToken}
                />
              )
            })()}
          {activeTab === 'budget' && (
            <BudgetView
              mode={mode}
              defaultBudget={settings.default_budget}
              enablePrivatePlugins={privateActive}
              refreshToken={refreshToken}
              handoffStrategy={handoffStrategy}
              onToast={showToast}
            />
          )}

          {/* Rational Disclaimer Footer */}
          <footer
            className={`shrink-0 border-t border-slate-800/60 text-center text-[11px] text-slate-500 ${
              lockArenaViewport ? 'mt-4 pt-3 lg:mt-2.5 lg:pt-2' : 'mt-10 pt-5'
            }`}
          >
            彩数观测站 LottoLab（单机全功能版 v1.0 · 深空 3D 观测站）｜ 彩票开奖属独立随机事件，历史统计与算法推演仅供个人研究与娱乐参考，请理性购彩。
          </footer>
        </main>

        {/* Mobile Bottom Dock */}
        <nav className="fixed inset-x-0 bottom-0 z-30 border-t border-slate-800/90 bg-[#070c18]/92 px-2 py-1.5 backdrop-blur-xl md:hidden">
          <div className="flex items-center justify-around">
            {navItems.map((item) => {
              const Icon = item.icon
              const active = activeTab === item.id
              return (
                <button
                  key={item.id}
                  onClick={() => setActiveTab(item.id)}
                  className={`flex flex-col items-center gap-0.5 rounded-xl px-2.5 py-1 text-[10px] font-medium transition ${
                    active
                      ? item.personal
                        ? 'text-violet-300'
                        : 'text-cyan-300'
                      : 'text-slate-400'
                  }`}
                >
                  <Icon className="h-4 w-4" />
                  <span>{item.shortLabel}</span>
                </button>
              )
            })}
          </div>
        </nav>

        {/* Toast Notification */}
        {toast && (
          <div className="fixed bottom-20 left-1/2 z-50 -translate-x-1/2 rounded-xl border border-cyan-500/40 bg-slate-900/95 px-4 py-2.5 text-xs font-medium text-cyan-100 shadow-2xl backdrop-blur-lg md:bottom-6">
            {toast}
          </div>
        )}

        {/* Settings Slide-Over Drawer */}
        <SettingsDrawer
          open={settingsOpen}
          onClose={() => setSettingsOpen(false)}
          status={status}
          settings={settings}
          syncLogs={syncLogs}
          isSyncing={isSyncing}
          onUpdateSettings={handleUpdateSettings}
          onTriggerSync={handleTriggerSync}
        />
      </div>
    </div>
  )
}
