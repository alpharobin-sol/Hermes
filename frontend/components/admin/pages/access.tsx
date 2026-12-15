"use client"

import { ROLE_LABEL, type Role } from "@/lib/admin/api"
import { ago, dateTime } from "@/lib/admin/format"
import { useConfirm } from "../confirm"
import { useAdminSession } from "../session"
import { Badge, ErrorNote, Facts, GUTTER, Notice, PageHeader, Panel, RoleNote, Table, Td, useAdminAction, useAdminData, useCan } from "../ui"

interface Access {
  me: { id: string; email: string; role: Role; expiresAt: string }
  admins: { email: string; role: Role; enrolled: boolean }[]
  allowlist: { on: boolean; entries: number; yourIp: string }
  origins: string[]
  sessions: { id: string; email: string; createdAt: string; lastSeen: string; expiresAt: string; ip: string | null; current: boolean }[]
}

export function AccessPage() {
  const { data, error, reload } = useAdminData<Access>("/access", 30_000)
  const { busy, error: actionError, run } = useAdminAction()
  const owner = useCan("owner")
  const { session } = useAdminSession()
  const confirm = useConfirm()

  async function endSession(id: string) {
    if (await run(`/access/sessions/${id}`, "DELETE")) void reload()
  }
  async function reset(email: string) {
    const ok = await confirm({
      title: `Reset the authenticator for ${email}?`,
      body: "Their sessions end, and their next sign-in sets up a new code.",
      action: "Reset authenticator",
      tone: "danger",
    })
    if (!ok) return
    if (await run("/access/reset-code", "POST", { email })) await reload()
  }

  return (
    <div className="flex flex-col gap-6">
      <PageHeader title="Access" note="Admins, roles, sessions and where sign-in works" />
      <ErrorNote error={error} />
      {actionError && <Notice tone="critical">{actionError}</Notice>}
      {data && (
        <div className={`flex flex-col ${GUTTER}`}>
          <Panel title="Admins" note="Set in ADMIN_EMAILS on the API (email:owner, email:operator, email:viewer). Taking an address out ends its sessions at once">
            <Table head={["Email", "Role", "Authenticator", ""]}>
              {data.admins.map((a) => (
                <tr key={a.email}>
                  <Td>
                    <span className="font-medium break-all">{a.email}</span>
                    {a.email === session?.email && <span className="ml-1.5 text-micro text-muted-foreground">You</span>}
                  </Td>
                  <Td>{ROLE_LABEL[a.role]}</Td>
                  <Td>{a.enrolled ? <Badge tone="good">Set up</Badge> : <Badge tone="info">On first sign-in</Badge>}</Td>
                  <Td className="text-right">
                    {owner && a.enrolled && a.email !== session?.email && (
                      <button type="button" disabled={busy} onClick={() => void reset(a.email)} className="btn-frame pill-32 text-small">
                        Reset authenticator
                      </button>
                    )}
                  </Td>
                </tr>
              ))}
            </Table>
            <dl className="mt-5 grid gap-x-6 gap-y-4 rounded-field bg-plate p-4 text-small md:grid-cols-3">
              <div>
                <dt className="font-semibold">Owner</dt>
                <dd className="mt-1 text-muted-foreground">Everything, plus delisting, caps, the score's settings, broadcasts, sessions and burns</dd>
              </div>
              <div>
                <dt className="font-semibold">Operator</dt>
                <dd className="mt-1 text-muted-foreground">Pauses, maintenance, the banner, Top rated, incident flags, test sends</dd>
              </div>
              <div>
                <dt className="font-semibold">Read-only</dt>
                <dd className="mt-1 text-muted-foreground">Every page, no changes</dd>
              </div>
            </dl>
          </Panel>

          <Panel title="Sessions" note="8 hours at most, or an hour without use. Only a hash of each token is stored">
            <Table head={["Email", "Signed in", "Last seen", "Ends", "IP", ""]}>
              {data.sessions.map((s) => (
                <tr key={s.id}>
                  <Td className="font-medium break-all">{s.email}</Td>
                  <Td>{dateTime(s.createdAt)}</Td>
                  <Td>{ago(s.lastSeen)}</Td>
                  <Td>{dateTime(s.expiresAt)}</Td>
                  <Td className="text-muted-foreground">{s.ip ?? "–"}</Td>
                  <Td className="text-right">
                    {s.current ? (
                      <span className="text-small text-muted-foreground">This session</span>
                    ) : (
                      owner && (
                        <button type="button" disabled={busy} onClick={() => void endSession(s.id)} className="btn-frame pill-32 text-small">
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

          <Panel title="Where sign-in works" note="Two people approving one change waits until Hermes has a team. Until then the audit log records every change">
            <Facts
              className="md:grid-cols-3"
              items={[
                {
                  label: "IP allowlist",
                  value: data.allowlist.on ? <Badge tone="good">On, {data.allowlist.entries} entries</Badge> : <Badge tone="warning">Off</Badge>,
                  sub: "ADMIN_IP_ALLOWLIST: addresses or ranges",
                },
                { label: "Your address now", value: data.allowlist.yourIp || "–", sub: "As the API sees it" },
                {
                  label: "Dashboard addresses",
                  value: data.origins.join(", ") || "–",
                  sub: "ADMIN_ORIGINS. A browser on any other site is refused",
                },
              ]}
            />
          </Panel>
        </div>
      )}
    </div>
  )
}
