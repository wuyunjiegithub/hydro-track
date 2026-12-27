import { useState } from 'react'
import { Check, Copy, Database, RefreshCw, Shield, Smartphone, Sparkles, X } from 'lucide-react'
import { isOfflineStandalone } from '../api'
import { PRIVATE_UI_PLUGINS } from '../plugins/privateRegistry'
import type { AppSettings, LotteryType, SyncLogItem, SystemStatus } from '../types'

interface Props {
  open: boolean
  onClose: () => void
  status: SystemStatus | null
  settings: AppSettings
  syncLogs: SyncLogItem[]
  isSyncing: boolean
  onUpdateSettings: (patch: Partial<AppSettings>) => Promise<void>
  onTriggerSync: (lottery: 'all' | LotteryType, mode: 'incremental' | 'full') => Promise<void>
}

export function SettingsDrawer({
  open,
  onClose,
  status,
  settings,
  syncLogs,
  isSyncing,
  onUpdateSettings,
  onTriggerSync,
}: Props) {
  const [copied, setCopied] = useState(false)
  const [savingKey, setSavingKey] = useState<string | null>(null)

  if (!open) return null

  const offlineApk = isOfflineStandalone()
  const proto = window.location.protocol === 'https:' ? 'https' : 'http'
  const portPart = window.location.port ? `:${window.location.port}` : ''
  const lanUrl = `${proto}://${status?.lan_ip || '127.0.0.1'}${portPart}`

  const handleToggle = async (key: keyof AppSettings, value: boolean) => {
    setSavingKey(String(key))
    try {
      await onUpdateSettings({ [key]: value })
    } finally {
      setSavingKey(null)
    }
  }

  const handleCopyLan = () => {
    navigator.clipboard?.writeText(lanUrl)
    setCopied(true)
    setTimeout(() => setCopied(false), 1800)
  }

  return (
    <div className="fixed inset-0 z-50 flex justify-end">
      <div
        className="absolute inset-0 bg-black/65 backdrop-blur-sm transition-opacity"
        onClick={onClose}
      />

      <aside className="relative z-10 flex h-full w-full max-w-md flex-col border-l border-slate-700/50 bg-[#080f1f]/95 shadow-2xl backdrop-blur-xl">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-slate-800 px-6 py-4">
          <div>
            <h2 className="text-base font-semibold text-white">观测站控制台设置</h2>
            <p className="text-xs text-slate-400">
              {offlineApk
                ? '手机纯离线单机模式 · 数据与设置本地存储于 IndexedDB'
                : '配置持久化保存至本地 SQLite 数据库'}
            </p>
          </div>
          <button
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 transition hover:bg-slate-800 hover:text-white"
            aria-label="关闭设置"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Content */}
        <div className="flex-1 space-y-6 overflow-y-auto px-6 py-5">
          {/* Optional local private strategy plugin switch (only shown when local private_plugins exist) */}
          {PRIVATE_UI_PLUGINS.length > 0 && (
            <section className="rounded-xl border border-violet-500/30 bg-violet-950/20 p-4">
              <div className="flex items-start justify-between gap-4">
                <div className="space-y-1">
                  <div className="flex items-center gap-2">
                    <Shield className="h-4 w-4 text-violet-400" />
                    <span className="text-sm font-semibold text-violet-100">
                      {PRIVATE_UI_PLUGINS[0].settingTitle}
                    </span>
                  </div>
                  <p className="text-xs leading-relaxed text-slate-400">
                    {PRIVATE_UI_PLUGINS[0].settingDescription}
                  </p>
                </div>
                <button
                  type="button"
                  disabled={savingKey === 'enable_private_plugins'}
                  onClick={() =>
                    handleToggle('enable_private_plugins', !settings.enable_private_plugins)
                  }
                  className={`relative mt-0.5 inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors ${
                    settings.enable_private_plugins ? 'bg-violet-500' : 'bg-slate-700'
                  }`}
                  role="switch"
                  aria-checked={settings.enable_private_plugins}
                >
                  <span
                    className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow transition ${
                      settings.enable_private_plugins ? 'translate-x-5' : 'translate-x-0'
                    }`}
                  />
                </button>
              </div>
            </section>
          )}

          {/* General toggles */}
          <section className="space-y-3">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-400">
              常规运行偏好
            </h3>

            <div className="flex items-center justify-between rounded-xl border border-slate-800 bg-slate-900/60 px-4 py-3">
              <div>
                <div className="text-sm font-medium text-slate-100">启动时自动增量拉取</div>
                <div className="text-xs text-slate-400">每次打开单机服务自动补齐最新开奖</div>
              </div>
              <button
                type="button"
                disabled={savingKey === 'auto_sync_on_startup'}
                onClick={() =>
                  handleToggle('auto_sync_on_startup', !settings.auto_sync_on_startup)
                }
                className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors ${
                  settings.auto_sync_on_startup ? 'bg-cyan-500' : 'bg-slate-700'
                }`}
              >
                <span
                  className={`inline-block h-5 w-5 transform rounded-full bg-white shadow transition ${
                    settings.auto_sync_on_startup ? 'translate-x-5' : 'translate-x-0'
                  }`}
                />
              </button>
            </div>

            <div className="flex items-center justify-between rounded-xl border border-slate-800 bg-slate-900/60 px-4 py-3">
              <div className="flex items-center gap-2.5">
                <Sparkles className="h-4 w-4 text-cyan-400" />
                <div>
                  <div className="text-sm font-medium text-slate-100">3D 视效与推演动效</div>
                  <div className="text-xs text-slate-400">关闭后优先展示轻量 2D 图表</div>
                </div>
              </div>
              <button
                type="button"
                disabled={savingKey === 'enable_3d_effects'}
                onClick={() => handleToggle('enable_3d_effects', !settings.enable_3d_effects)}
                className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors ${
                  settings.enable_3d_effects ? 'bg-cyan-500' : 'bg-slate-700'
                }`}
              >
                <span
                  className={`inline-block h-5 w-5 transform rounded-full bg-white shadow transition ${
                    settings.enable_3d_effects ? 'translate-x-5' : 'translate-x-0'
                  }`}
                />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <label className="rounded-xl border border-slate-800 bg-slate-900/60 p-3">
                <span className="block text-xs text-slate-400">默认预算（2-500元）</span>
                <input
                  type="number"
                  min={2}
                  max={500}
                  step={2}
                  value={settings.default_budget}
                  onChange={(e) => {
                    const v = Math.min(500, Math.max(2, Number(e.target.value) || 20))
                    onUpdateSettings({ default_budget: v })
                  }}
                  className="mt-1.5 w-full rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-sm font-semibold text-white outline-none focus:border-cyan-500"
                />
              </label>
              <label className="rounded-xl border border-slate-800 bg-slate-900/60 p-3">
                <span className="block text-xs text-slate-400">默认回溯期数</span>
                <select
                  value={settings.default_window}
                  onChange={(e) => onUpdateSettings({ default_window: Number(e.target.value) })}
                  className="mt-1.5 w-full rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-sm font-semibold text-white outline-none focus:border-cyan-500"
                >
                  {[30, 50, 100, 200, 500].map((w) => (
                    <option key={w} value={w}>
                      近 {w} 期
                    </option>
                  ))}
                </select>
              </label>
            </div>
          </section>

          {/* LAN mobile access (hidden in offline standalone APK) */}
          {!offlineApk && (
            <section className="space-y-2.5">
              <h3 className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-slate-400">
                <Smartphone className="h-3.5 w-3.5" />
                局域网手机端直连
              </h3>
              <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-3.5">
                <p className="text-xs text-slate-400">
                  同一 Wi-Fi 下，手机浏览器打开以下地址即可自适应访问：
                </p>
                <div className="mt-2 flex items-center justify-between gap-2 rounded-lg border border-slate-700/80 bg-slate-950 px-3 py-2">
                  <code className="truncate text-xs text-cyan-300">{lanUrl}</code>
                  <button
                    onClick={handleCopyLan}
                    className="inline-flex shrink-0 items-center gap-1 rounded-md bg-slate-800 px-2 py-1 text-xs text-slate-200 transition hover:bg-slate-700"
                  >
                    {copied ? (
                      <>
                        <Check className="h-3.5 w-3.5 text-emerald-400" />
                        已复制
                      </>
                    ) : (
                      <>
                        <Copy className="h-3.5 w-3.5" />
                        复制
                      </>
                    )}
                  </button>
                </div>
              </div>
            </section>
          )}

          {/* Database & sync maintenance */}
          <section className="space-y-3">
            <h3 className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-slate-400">
              <Database className="h-3.5 w-3.5" />
              本地库维护与同步日志
            </h3>
            <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-3.5 text-xs">
              <div className="flex items-center justify-between text-slate-300">
                <span>SQLite 库大小</span>
                <span className="font-mono text-cyan-300">
                  {status ? `${(status.database.size_kb / 1024).toFixed(2)} MB` : '--'}
                </span>
              </div>
              <div className="mt-1 truncate font-mono text-[11px] text-slate-500">
                {status?.database.path || '--'}
              </div>
              <div className="mt-3 grid grid-cols-2 gap-2">
                <button
                  disabled={isSyncing}
                  onClick={() => onTriggerSync('all', 'incremental')}
                  className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-cyan-500/40 bg-cyan-500/15 px-3 py-2 text-xs font-medium text-cyan-200 transition hover:bg-cyan-500/25 disabled:opacity-50"
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${isSyncing ? 'animate-spin' : ''}`} />
                  增量刷新双彩种
                </button>
                <button
                  disabled={isSyncing}
                  onClick={() => onTriggerSync('all', 'full')}
                  className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800/80 px-3 py-2 text-xs font-medium text-slate-200 transition hover:bg-slate-700 disabled:opacity-50"
                >
                  全量校验同步
                </button>
              </div>
            </div>

            {syncLogs.length > 0 && (
              <div className="space-y-1.5">
                {syncLogs.slice(0, 6).map((log) => (
                  <div
                    key={log.id}
                    className="flex items-center justify-between rounded-lg border border-slate-800/80 bg-slate-950/60 px-3 py-2 text-[11px]"
                  >
                    <div className="min-w-0 flex-1 pr-2">
                      <div className="flex items-center gap-1.5">
                        <span
                          className={`rounded px-1.5 py-0.5 font-semibold uppercase ${
                            log.lottery_type === 'ssq'
                              ? 'bg-rose-500/20 text-rose-300'
                              : 'bg-blue-500/20 text-blue-300'
                          }`}
                        >
                          {log.lottery_type}
                        </span>
                        <span className="text-slate-400">
                          {log.trigger} · {log.mode}
                        </span>
                        <span
                          className={
                            log.status === 'success' ? 'text-emerald-400' : 'text-rose-400'
                          }
                        >
                          {log.status === 'success' ? '成功' : '失败'}
                        </span>
                      </div>
                      <div className="mt-0.5 truncate text-slate-400">{log.message}</div>
                    </div>
                    <div className="shrink-0 text-right font-mono text-slate-500">
                      <div>{log.duration_ms}ms</div>
                      <div>{log.created_at.slice(5, 16).replace('T', ' ')}</div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      </aside>
    </div>
  )
}
