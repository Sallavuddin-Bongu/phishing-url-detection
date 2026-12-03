import { useCallback, useEffect, useState } from 'react'
import { Eye, Search, Trash2 } from 'lucide-react'
import { errorMessage } from '../../api/client'
import { adminApi } from '../../api/services'
import type { AdminUser, Page, Scan, User } from '../../api/types'
import { Modal, PageHeader, Pagination, PredictionBadge, Spinner, fmtDate } from '../../components/ui'
import { useAuth } from '../../context/AuthContext'
import { useToast } from '../../context/ToastContext'

export default function AdminUsers() {
  const { user: me } = useAuth()
  const [q, setQ] = useState({ search: '', role: '', status: '', page: 1 })
  const [data, setData] = useState<Page<AdminUser> | null>(null)
  const [detail, setDetail] = useState<{ user: User; totals: Record<string, number>; recent_scans: Scan[] } | null>(null)
  const [del, setDel] = useState<AdminUser | null>(null)
  const [confirmEmail, setConfirmEmail] = useState('')
  const [busyId, setBusyId] = useState<number | null>(null)
  const toast = useToast()

  const load = useCallback(() => adminApi.users(q).then(setData).catch((e) => toast.error(errorMessage(e))), [q, toast])
  useEffect(() => { const t = setTimeout(load, 250); return () => clearTimeout(t) }, [load])

  const patch = async (u: AdminUser, body: { is_active?: boolean; role?: string }) => {
    setBusyId(u.id)
    try { await adminApi.updateUser(u.id, body); toast.success('User updated.'); load() }
    catch (e) { toast.error(errorMessage(e)) } finally { setBusyId(null) }
  }
  const doDelete = async () => {
    if (!del) return
    try { const r = await adminApi.deleteUser(del.id, confirmEmail); toast.success(r.message); setDel(null); setConfirmEmail(''); load() }
    catch (e) { toast.error(errorMessage(e)) }
  }

  return (
    <>
      <PageHeader title="User Management" subtitle="View, activate/deactivate, change roles and remove accounts" />
      <div className="card">
        <div className="grid gap-3 sm:grid-cols-4">
          <div className="relative sm:col-span-2">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" />
            <input className="input pl-9" placeholder="Search name or email…" value={q.search} aria-label="Search users"
              onChange={(e) => setQ({ ...q, search: e.target.value, page: 1 })} />
          </div>
          <select className="input" value={q.role} onChange={(e) => setQ({ ...q, role: e.target.value, page: 1 })} aria-label="Role">
            <option value="">All roles</option><option value="user">User</option><option value="admin">Admin</option>
          </select>
          <select className="input" value={q.status} onChange={(e) => setQ({ ...q, status: e.target.value, page: 1 })} aria-label="Status">
            <option value="">All statuses</option><option value="active">Active</option><option value="inactive">Inactive</option><option value="unverified">Unverified</option>
          </select>
        </div>
        <div className="mt-4 overflow-x-auto">
          <table className="data-table w-full min-w-[820px] text-sm">
            <thead><tr>
              <th className="py-2">User</th><th>Role</th><th>Status</th><th>Scans</th><th>Joined</th><th className="text-right">Actions</th></tr></thead>
            <tbody>
              {data?.items.map((u) => {
                const self = u.id === me?.id
                return (
                  <tr key={u.id} className="border-b border-navy-700/50">
                    <td className="py-3"><p className="font-medium text-slate-200">{u.full_name}{self && <span className="ml-2 text-xs text-blue-400">(you)</span>}</p><p className="text-xs text-slate-500">{u.email}</p></td>
                    <td>
                      <select className="input w-28 py-1.5 text-xs" value={u.role} disabled={self || busyId === u.id} aria-label={`Role for ${u.email}`}
                        onChange={(e) => patch(u, { role: e.target.value })}>
                        <option value="user">User</option><option value="admin">Admin</option>
                      </select>
                    </td>
                    <td>
                      <span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${u.is_active ? 'bg-emerald-500/15 text-emerald-300' : 'bg-slate-500/20 text-slate-400'}`}>{u.is_active ? 'Active' : 'Inactive'}</span>
                      {!u.is_verified && <span className="ml-1 rounded-full bg-yellow-500/15 px-2 py-0.5 text-xs text-yellow-300">Unverified</span>}
                    </td>
                    <td className="tabular-nums">{u.scan_count}</td>
                    <td className="whitespace-nowrap text-slate-400">{fmtDate(u.created_at)}</td>
                    <td className="whitespace-nowrap text-right">
                      <button className="btn-ghost px-2 py-1.5" aria-label="View user" onClick={() => adminApi.user(u.id).then(setDetail).catch((e) => toast.error(errorMessage(e)))}><Eye className="h-4 w-4" /></button>
                      <button className="btn-secondary px-2.5 py-1.5 text-xs" disabled={self || busyId === u.id} onClick={() => patch(u, { is_active: !u.is_active })}>
                        {busyId === u.id ? <Spinner className="h-3 w-3" /> : u.is_active ? 'Deactivate' : 'Activate'}
                      </button>
                      <button className="btn-ghost ml-1 px-2 py-1.5 hover:text-red-300" disabled={self} aria-label="Delete user" onClick={() => setDel(u)}><Trash2 className="h-4 w-4" /></button>
                    </td>
                  </tr>
                )
              })}
              {data?.items.length === 0 && <tr><td colSpan={6} className="py-10 text-center text-slate-500">No users match these filters.</td></tr>}
            </tbody>
          </table>
        </div>
        {data && data.total > 0 && <Pagination page={data.page} pageSize={data.page_size} total={data.total} onPage={(p) => setQ({ ...q, page: p })} />}
      </div>

      <Modal open={!!detail} title="Account details" onClose={() => setDetail(null)} wide>
        {detail && <div className="space-y-4 text-sm">
          <dl className="grid gap-3 sm:grid-cols-2">
            {[['Name', detail.user.full_name], ['Email', detail.user.email], ['Phone', detail.user.phone || '—'], ['Role', detail.user.role],
              ['Verified', detail.user.is_verified ? 'Yes' : 'No'], ['Active', detail.user.is_active ? 'Yes' : 'No'],
              ['Joined', fmtDate(detail.user.created_at)], ['Last login', fmtDate(detail.user.last_login_at)]].map(([k, v]) => (
              <div key={k} className="rounded-lg bg-navy-850 p-3"><dt className="text-xs text-slate-500">{k}</dt><dd className="text-slate-200">{v}</dd></div>
            ))}
          </dl>
          <p className="text-slate-400">Scans: {detail.totals.total} total · {detail.totals.safe} safe · {detail.totals.suspicious} suspicious · {detail.totals.phishing} phishing</p>
          <ul className="divide-y divide-navy-700/60">
            {detail.recent_scans.map((s) => <li key={s.id} className="flex items-center justify-between gap-2 py-2"><span className="truncate font-mono text-xs">{s.url}</span><PredictionBadge value={s.prediction} /></li>)}
          </ul>
        </div>}
      </Modal>

      <Modal open={!!del} title="Delete user permanently?" onClose={() => { setDel(null); setConfirmEmail('') }}>
        <p className="text-sm text-slate-300">This deletes <b>{del?.email}</b> and all of their scan history. This cannot be undone.</p>
        <label className="label mt-4" htmlFor="confirm-email">Type the user&apos;s email to confirm</label>
        <input id="confirm-email" className="input" value={confirmEmail} onChange={(e) => setConfirmEmail(e.target.value)} placeholder={del?.email} />
        <div className="mt-5 flex justify-end gap-2">
          <button className="btn-secondary" onClick={() => setDel(null)}>Cancel</button>
          <button className="btn-danger" disabled={confirmEmail.trim().toLowerCase() !== del?.email} onClick={doDelete}>Delete user</button>
        </div>
      </Modal>
    </>
  )
}
