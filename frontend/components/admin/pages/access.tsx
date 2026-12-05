"use client"

import { ROLE_LABEL, type Role } from "@/lib/admin/api"
import { ago, dateTime, shortAddress } from "@/lib/admin/format"
import { useAdminSession } from "../session"
import { Badge, ErrorNote, Notice, PageHeader, Panel, RoleNote, Table, Td, useAdminAction, useAdminData, useCan } from "../ui"

interface Access {
  me: { id: string; wallet: string; role: Role; expiresAt: string }
  admins: { wallet: string; role: Role; enrolled: boolean }[]
  allowlist: { on: boolean; entries: number; yourIp: string }
  origins: string[]
  sessions: { id: string; wallet: string; createdAt: string; lastSeen: string; expiresAt: string; ip: string | null; current: boolean }[]
}

export function AccessPage() {
  const { data, error, reload } = useAdminData<Access>("/access", 30_000)
  const { busy, error: actionError, run } = useAdminAction()
  const owner = useCan("owner")
  const { session } = useAdminSession()

  async function endSession(id: string) {
    if (await run(`/access/sessions/${id}`, "DELETE")) void reload()
  }
  async function reset(wallet: string) {
    if (!window.confirm(`Reset the authenticator for ${shortAddress(wallet)}? Their sessions end, and their next sign-in sets up a new code.`)) return
    if (await run("/access/reset-code", "POST", { wallet })) void reload()
  }

  return (
    <div className="flex flex-col gap-6">
      <PageHeader eyebrow="Security" title="Access" />
      <ErrorNote error={error} />
      {actionError && <Notice tone="critical">{actionError}</Notice>}
      {data && (
        <>
          <Panel title="Admins" note="Set in ADMIN_WALLETS on the API (address:owner, address:operator, address:viewer). Taking a wallet out ends its sessions at once.">
            <Table head={["Wallet", "Role", "Authenticator", ""]}>
              {data.admins.map((a) => (
                <tr key={a.wallet}>
                  <Td>
                    <span className="font-medium" title={a.wallet}>
                      {shortAddress(a.wallet)}
                    </span>
                    {a.wallet === session?.wallet && <span className="ml-1.5 text-micro text-muted-foreground">You</span>}
                  </Td>
                  <Td>{ROLE_LABEL[a.role]}</Td>
                  <Td>{a.enrolled ? <Badge tone="good">Set up</Badge> : <Badge tone="info">On first sign-in</Badge>}</Td>
                  <Td className="text-right">
                    {owner && a.enrolled && a.wallet !== session?.wallet && (
                      <button type="button" disabled={busy} onClick={() => void reset(a.wallet)} className="btn-frame h-8 px-3 text-small">
                        Reset authenticator
                      </button>
                    )}
                  </Td>
                </tr>
              ))}
            </Table>
            <dl className="mt-5 grid gap-3 text-small md:grid-cols-3">
              <div>
                <dt className="label-caps">Owner</dt>
                <dd className="mt-1 text-muted-foreground">Everything, plus delisting, caps, the score's settings, broadcasts, sessions and burns</dd>
              </div>
              <div>
                <dt className="label-caps">Operator</dt>
                <dd className="mt-1 text-muted-foreground">Pauses, maintenance, the banner, Top rated, incident flags, test sends</dd>
              </div>
              <div>
                <dt className="label-caps">Read-only</dt>
                <dd className="mt-1 text-muted-foreground">Every page, no changes</dd>
              </div>
            </dl>
          </Panel>

          <Panel title="Sessions" note="8 hours at most, or an hour without use. Only a hash of each token is stored.">
            <Table head={["Wallet", "Signed in", "Last seen", "Ends", "IP", ""]}>
              {data.sessions.map((s) => (
                <tr key={s.id}>
                  <Td className="font-medium">{shortAddress(s.wallet)}</Td>
                  <Td>{dateTime(s.createdAt)}</Td>
                  <Td>{ago(s.lastSeen)}</Td>
                  <Td>{dateTime(s.expiresAt)}</Td>
                  <Td className="text-muted-foreground">{s.ip ?? "–"}</Td>
                  <Td className="text-right">
                    {s.current ? (
                      <span className="text-small text-muted-foreground">This session</span>
                    ) : (
                      owner && (
                        <button type="button" disabled={busy} onClick={() => void endSession(s.id)} className="btn-frame h-8 px-3 text-small">
                          End
                        </button>
                      )
                    )}
                  </Td>
                </tr>
              ))}
            </Table>
            <RoleNote min="owner" />
          </Panel>

          <Panel title="Where sign-in works">
            <div className="grid gap-5 md:grid-cols-2">
              <div>
                <div className="label-caps">IP allowlist</div>
                <div className="mt-1.5 flex items-center gap-2">
                  {data.allowlist.on ? <Badge tone="good">On, {data.allowlist.entries} entries</Badge> : <Badge tone="warning">Off</Badge>}
                </div>
                <p className="mt-1.5 text-small text-muted-foreground">
                  ADMIN_IP_ALLOWLIST on the API: addresses or ranges, comma separated. Your address now: <span className="font-medium text-foreground">{data.allowlist.yourIp || "–"}</span>
                </p>
              </div>
              <div>
                <div className="label-caps">Dashboard addresses</div>
                <ul className="mt-1.5 text-small">
                  {data.origins.map((o) => (
                    <li key={o}>{o}</li>
                  ))}
                </ul>
                <p className="mt-1.5 text-small text-muted-foreground">ADMIN_ORIGINS on the API. A browser on any other site is refused.</p>
              </div>
            </div>
            <p className="mt-5 text-small text-muted-foreground">
              Two people approving one change waits until Hermes has a team. Until then the audit log records who changed what, before and after.
            </p>
          </Panel>
        </>
      )}
    </div>
  )
}
