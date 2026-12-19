import React, { useState as use, useEffect, useRef } from "react";
import { createRoot } from "react-dom/client";
import {
  LayoutDashboard,
  Radio,
  TriangleAlert,
  Bell,
  Users,
  Settings,
  Activity,
  LogOut,
  ArrowRight,
  Plus,
  Globe2,
  Braces,
  Search,
  ChevronRight,
  ChevronLeft,
  Menu,
  X,
  RefreshCw,
  CheckCircle2,
  Mail,
  FileDown,
  Server,
  ScrollText,
  Layers,
  ArrowUpRight,
  Timer,
  Inbox,
} from "lucide-react";
import "@fontsource-variable/inter/index.css";
import "./style.css";
const root = "/api/v1";
async function api(path, method = "GET", body) {
  const res = await fetch(root + path, {
    method,
    headers: { "Content-Type": "application/json" },
    body: body && JSON.stringify(body),
  });
  const value = await res.json();
  if (!res.ok) {
    if (res.status === 401 && path !== "/auth/login")
      window.dispatchEvent(new Event("signedout"));
    throw Error(value.error);
  }
  return value;
}
const when = (d) =>
  d
    ? new Date(d).toLocaleString(undefined, {
        month: "short",
        day: "numeric",
        hour: "2-digit",
        minute: "2-digit",
        second: "2-digit",
      })
    : "—";
const formData = (e) => Object.fromEntries(new FormData(e.currentTarget));
const badge = (s) => (
  <span className={"badge " + s?.split(" ")[0]}>
    <i />
    {s}
  </span>
);
const Logo = () => (
  <div className="logo">
    <img src="/mark.svg" alt="" />
    <span>
      WebScope<small>REXAURA</small>
    </span>
  </div>
);
function Field({ label, ...p }) {
  return (
    <label>
      {label}
      <input {...p} />
    </label>
  );
}
function Login({ reload }) {
  const [err, error] = use(""),
    [busy, set] = use(false);
  return (
    <main className="login">
      <section>
        <Logo />
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            set(true);
            try {
              await api("/auth/login", "POST", formData(e));
              await reload();
            } catch (e) {
              error(e.message);
            } finally {
              set(false);
            }
          }}
        >
          <p className="eyebrow">OPERATIONS CONSOLE</p>
          <h1>Welcome back</h1>
          <p>Sign in to your monitoring workspace.</p>
          <Field
            label="Email address"
            type="email"
            required
            name="email"
            autoComplete="username"
            placeholder="you@company.com"
          />
          <Field
            label="Password"
            name="password"
            required
            type="password"
            autoComplete="current-password"
            placeholder="Enter your password"
          />
          {err && <div role="alert">{err}</div>}
          <button className="primary" disabled={busy}>
            {busy ? "Signing in…" : "Sign in"} <ArrowRight />
          </button>
        </form>
        <small>REXAURA &nbsp; / &nbsp; WebScope 0.1</small>
      </section>
      <aside className="art">
        <div className="radar">
          <svg viewBox="0 0 520 520" aria-hidden="true">
            {[60, 115, 170, 225, 255].map((r) => (
              <circle
                key={r}
                cx="260"
                cy="260"
                r={r}
                stroke="#ffffff30"
                fill="none"
                strokeDasharray={r === 255 ? "2 6" : ""}
              />
            ))}
            <path d="M260 5V515M5 260H515" stroke="#ffffff22" />
            <path d="M260 260L456 68A275 275 0 0 0 290 0Z" fill="url(#beam)" />
            <defs>
              <linearGradient id="beam">
                <stop stopColor="#fc9972" stopOpacity="0" />
                <stop offset="1" stopColor="#fc9972" stopOpacity=".5" />
              </linearGradient>
            </defs>
            {[
              [140, 140],
              [320, 162],
              [452, 376],
              [171, 333],
              [426, 95],
            ].map(([x, y]) => (
              <g key={x}>
                <circle cx={x} cy={y} r="14" fill="#ffa27733" />
                <circle cx={x} cy={y} r="5" fill="#ffc6a6" />
              </g>
            ))}
            <path
              d="M223 260H239L250 231L269 287L281 260H297"
              fill="none"
              stroke="white"
              strokeWidth="5"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
        </div>
        <div>
          <h2>Service health, in focus.</h2>
          <p>Track availability, investigate incidents and verify recovery.</p>
        </div>
      </aside>
    </main>
  );
}
const nav = [
  ["Overview", LayoutDashboard],
  ["Monitors", Radio],
  ["Incidents", TriangleAlert],
  ["Notifications", Bell],
  ["People", Users],
  ["Delivery", Mail],
  ["System", Server],
  ["Audit log", ScrollText],
];
const colors = {
  Overdue: "#b97f16",
  Healthy: "#17876e",
  Verifying: "#efa544",
  Down: "#d05245",
  Recovering: "#6e88be",
  Paused: "#aaa9b1",
  Maintenance: "#637495",
  Pending: "#c8c9cd",
  Unknown: "#9586b3",
};
function Summary({ o, go }) {
  const n = Object.values(o.states).reduce((a, b) => a + b, 0),
    chart = Array.from({ length: 24 }, (_, i) => {
      const t = Date.parse(o.start) + i * 3600000;
      const entry = o.series.find((x) => Date.parse(x._id) === t);
      return {
        time: new Date(t).toLocaleTimeString("en-GB", {
          hour: "2-digit",
          minute: "2-digit",
        }),
        v: entry ? Math.round(entry.ms / entry.total) : null,
      };
    });
  const max = Math.max(
    100,
    Math.ceil((Math.max(...chart.map((x) => x.v || 0)) * 1.2) / 100) * 100,
  );
  const xy = (i) => [(i * 600) / 23, 134 - (128 * chart[i].v) / max];
  let sum = 0;
  return (
    <>
      <div className="metrics">
        {[
          [Layers, "Monitors", n, "Registered targets", "Monitors"],
          [
            CheckCircle2,
            "Pass rate",
            o.rate === null ? "—" : o.rate + "%",
            o.checks.toLocaleString() + " eligible checks",
          ],
          [
            Timer,
            "Mean response",
            o.latency === null ? "—" : o.latency + " ms",
            "Completed checks",
          ],
          [
            TriangleAlert,
            "Open incidents",
            o.open,
            "Awaiting resolution",
            "Incidents",
          ],
        ].map(([Icon, title, val, hint, to]) => (
          <article className="metric" key={title}>
            <header>
              <span>
                <Icon />
                {title}
              </span>
              {to && (
                <button
                  className="icon"
                  aria-label={"View " + to}
                  onClick={() => go(to)}
                >
                  <ArrowUpRight />
                </button>
              )}
            </header>
            <strong>{val}</strong>
            <small>{hint}</small>
          </article>
        ))}
      </div>
      <div className="charts">
        <article>
          <header>
            <h2>Response time</h2>
            <small>Hourly mean · ms</small>
          </header>
          {!o.checks ? (
            <Empty text="The chart starts with your first completed check." />
          ) : (
            <div className="plot">
              <div className="yaxis">
                {[1, 0.75, 0.5, 0.25, 0].map((y) => (
                  <span key={y}>{max * y}</span>
                ))}
              </div>
              <svg
                viewBox="0 0 600 140"
                preserveAspectRatio="none"
                role="img"
                aria-label="Hourly mean response time"
              >
                <defs>
                  <linearGradient id="area" x1="0" y1="0" x2="0" y2="1">
                    <stop stopColor="#13866d" stopOpacity=".2" />
                    <stop offset="1" stopColor="#13866d" stopOpacity=".01" />
                  </linearGradient>
                </defs>
                {[6, 38, 70, 102, 134].map((y) => (
                  <path
                    key={y}
                    d={"M0 " + y + "H600"}
                    stroke="#ebece9"
                    strokeDasharray="4 4"
                  />
                ))}
                {chart.map(
                  ({ v, time }, i) =>
                    v !== null && (
                      <g key={i}>
                        {i > 0 && chart[i - 1].v !== null && (
                          <>
                            <path
                              d={
                                "M" +
                                xy(i - 1)[0] +
                                " 134L" +
                                xy(i - 1) +
                                "L" +
                                xy(i) +
                                "V134Z"
                              }
                              fill="url(#area)"
                            />
                            <path
                              d={"M" + xy(i - 1) + "L" + xy(i)}
                              stroke="#17876e"
                              strokeWidth="2.5"
                            />
                          </>
                        )}
                        <circle
                          cx={xy(i)[0]}
                          cy={xy(i)[1]}
                          r="3.5"
                          fill="#17876e"
                        >
                          <title>
                            {time} · {v} ms
                          </title>
                        </circle>
                      </g>
                    ),
                )}
              </svg>
              <div className="xaxis">
                {[0, 6, 12, 18, 23].map((i) => (
                  <span key={i}>{chart[i].time}</span>
                ))}
              </div>
            </div>
          )}
        </article>
        <article>
          <header>
            <h2>Monitor health</h2>
            <Activity />
          </header>
          <div className="donutArea">
            <div className="donut">
              <svg viewBox="0 0 120 120">
                <circle
                  cx="60"
                  cy="60"
                  r="52"
                  fill="none"
                  stroke="#f0efec"
                  strokeWidth="11"
                />
                {Object.entries(o.states).map(([k, v]) => {
                  const from = sum;
                  sum += (100 * v) / n;
                  return (
                    <circle
                      key={k}
                      cx="60"
                      cy="60"
                      r="52"
                      fill="none"
                      stroke={colors[k]}
                      strokeWidth="11"
                      pathLength="100"
                      strokeDasharray={(100 * v) / n + " 100"}
                      strokeDashoffset={-from}
                      transform="rotate(-90 60 60)"
                    />
                  );
                })}
              </svg>
              <div>
                <strong>{n}</strong>
                <small>Total</small>
              </div>
            </div>
            <div className="legend">
              {[
                ...new Set([
                  "Healthy",
                  "Down",
                  "Paused",
                  ...Object.keys(o.states),
                ]),
              ].map((k) => (
                <span key={k}>
                  <i style={{ background: colors[k] }} />
                  {k}
                  <b>{o.states[k] || 0}</b>
                </span>
              ))}
            </div>
          </div>
        </article>
      </div>
    </>
  );
}
function Empty({ text, children }) {
  return (
    <div className="empty">
      <Inbox />
      <p>{text}</p>
      {children}
    </div>
  );
}
function Dialog({ title, close, children }) {
  const ref = useRef();
  useEffect(() => {
    const d = ref.current;
    d.showModal();
    return () => d.close();
  }, []);
  return (
    <dialog ref={ref} onCancel={close}>
      <header>
        <h2>{title}</h2>
        <button aria-label="Close" className="icon" onClick={close}>
          <X />
        </button>
      </header>
      {children}
    </dialog>
  );
}
function Editor({ m = {}, clients, run }) {
  const [kind, set] = use(m.kind || "Website");
  return (
    <form
      className="fields"
      onSubmit={(e) => {
        e.preventDefault();
        const d = formData(e);
        for (const k of [
          "interval",
          "timeout",
          "expected",
          "failAfter",
          "recoverAfter",
          "warnDays",
        ])
          d[k] = Number(d[k]);
        d.clientId = m.clientId || d.clientId || null;
        d.kind = kind;
        d.watchChanges = !!d.watchChanges;
        run(
          "/monitors" + (m._id ? "/" + m._id : ""),
          d,
          m._id ? "PUT" : "POST",
        );
      }}
    >
      <Field
        className="wide"
        label="Monitor name"
        name="name"
        required
        placeholder="Storefront"
        defaultValue={m.name}
        maxLength={80}
      />
      <Field
        className="wide"
        label="Public URL"
        name="url"
        type="url"
        placeholder="https://example.com/health"
        readOnly={!!m._id}
        defaultValue={m.url}
        required
      />
      <small className="wide">
        Use a public address you’re authorized to check. Omit queries and
        secrets. Checks use GET.
      </small>
      <label>
        Type
        <select
          disabled={!!m._id}
          value={kind}
          onChange={(e) => set(e.target.value)}
        >
          <option>Website</option>
          <option>API</option>
        </select>
      </label>
      <label>
        Client
        <select
          name="clientId"
          disabled={!!m._id}
          defaultValue={m.clientId || ""}
        >
          <option value="">Internal</option>
          {clients.map((c) => (
            <option key={c._id} value={c._id}>
              {c.name}
            </option>
          ))}
        </select>
      </label>
      {[
        ["Interval (seconds)", "interval", 60, 60, 86400],
        ["Timeout (seconds)", "timeout", 10, 1, 20],
        ["Expected HTTP status", "expected", 200, 200, 599],
        ["TLS warning (days)", "warnDays", 15, 1, 90],
        ["Failures to open", "failAfter", 3, 1, 10],
        ["Passes to resolve", "recoverAfter", 2, 1, 10],
      ].map(([label, k, v, min, max]) => (
        <Field
          required
          key={k}
          label={label}
          name={k}
          type="number"
          min={min}
          max={max}
          defaultValue={m[k] ?? v}
        />
      ))}
      <Field
        className="wide"
        label="Required text (optional)"
        name="contains"
        defaultValue={m.contains}
      />
      {kind === "API" ? (
        <>
          <Field
            label="JSON field (optional)"
            name="jsonPath"
            placeholder="data.status"
            defaultValue={m.jsonPath}
          />
          <Field label="Expected value" name="equals" defaultValue={m.equals} />
        </>
      ) : (
        <label className="check wide">
          <input
            name="watchChanges"
            type="checkbox"
            defaultChecked={m.watchChanges}
          />
          Notify on page text changes
        </label>
      )}
      <button className="primary wide">
        {m._id ? "Save configuration" : "Create monitor"}
      </button>
    </form>
  );
}
function Detail({ item, history, user, run, show }) {
  const m = item,
    l = m.last,
    admin = user.role === "Admin",
    act = (action) => run("/monitors/" + m._id + "/actions", { action });
  return (
    <div className="detail">
      <p className="url">{m.url}</p>
      <div className="row">
        {badge(m.display)}
        <span>Every {m.interval}s</span>
        <a href={root + "/monitors/" + m._id + "/report.pdf"}>
          <FileDown /> 7-day PDF
        </a>
      </div>
      <p>
        Last check · {when(m.lastAt)}
        <br />
        Next scheduled · {m.enabled ? when(m.scheduled) : "Paused"}
        <br />
        Certificate expiry · {when(l?.expiry)}
      </p>
      {l?.missing?.length > 0 && (
        <p>Missing headers · {l.missing.join(", ")}</p>
      )}
      {l?.seo && (
        <p>
          Page metadata ·{" "}
          {Object.entries(l.seo)
            .map(([k, v]) => k + (v ? " present" : " absent"))
            .join(" / ")}
        </p>
      )}
      <div className="row">
        {["Admin", "Engineer"].includes(user.role) && m.enabled && (
          <button onClick={() => act("Check now")}>Check now</button>
        )}
        {admin && (
          <>
            <button onClick={() => show({ type: "Edit monitor", m })}>
              Edit
            </button>
            <button onClick={() => act(m.enabled ? "Pause" : "Resume")}>
              {m.enabled ? "Pause" : "Resume"}
            </button>
            <button
              onClick={() =>
                act(
                  Date.parse(m.muteUntil) > Date.now()
                    ? "End maintenance"
                    : "Mute 1h",
                )
              }
            >
              {Date.parse(m.muteUntil) > Date.now()
                ? "End maintenance"
                : "Mute 1h"}
            </button>
            <button
              onClick={() =>
                confirm("Archive this monitor and stop checks?") &&
                act("Archive")
              }
            >
              Archive
            </button>
          </>
        )}
      </div>
      <h3>Latest checks</h3>
      {history.map((r) => (
        <div key={r._id} className="line">
          {badge(r.maintenance ? "Maintenance" : r.outcome)}
          <span>
            {r.reason} · {r.ms} ms
          </span>
          <small>{when(r.at)}</small>
        </div>
      ))}
      {!history.length && <p>Waiting for the first result.</p>}
    </div>
  );
}
function App() {
  const [u, user] = use(undefined),
    [tab, page] = use("Overview"),
    [q, query] = use(""),
    [filter, filterBy] = use(""),
    [p, num] = use(1),
    [v, refresh] = use(0),
    [info, update] = use(null),
    [err, error] = use(""),
    [modal, show] = use(null),
    [menu, toggle] = use(false),
    [busy, setBusy] = use(false),
    [message, notify] = use("");
  const admin = u?.role === "Admin";
  async function reload() {
    try {
      user((await api("/me")).data);
    } catch (e) {
      user(null);
      if (e.message !== "Sign in to continue.") error(e.message);
    }
  }
  function go(t) {
    page(t);
    update(null);
    num(1);
    query("");
    filterBy("");
    toggle(false);
    error("");
    show(null);
  }
  useEffect(() => {
    reload();
    const out = () => {
      user(null);
      go("Overview");
    };
    window.addEventListener("signedout", out);
    return () => window.removeEventListener("signedout", out);
  }, []);
  useEffect(() => {
    if (!u) return;
    let live = true,
      timer;
    async function fetchData() {
      try {
        const path = {
          Overview: "monitors",
          Monitors: "monitors",
          Incidents: "incidents",
          Notifications: "events",
          People: "users",
          Delivery: "mail",
          System: "system",
          "Audit log": "audit",
        }[tab];
        const [rows, o, clients] = await Promise.all([
          api(
            "/" +
              path +
              "?page=" +
              p +
              "&size=" +
              (tab === "Overview" ? 6 : 20) +
              "&q=" +
              encodeURIComponent(q) +
              "&state=" +
              filter,
          ),
          tab === "Overview" ? api("/overview") : null,
          admin ? api("/clients?size=100") : null,
        ]);
        if (live) {
          update({
            rows: rows.data,
            o: o?.data,
            meta: rows.meta,
            clients: clients?.data || [],
            time: when(new Date()),
          });
          error("");
        }
      } catch (e) {
        if (live) error(e.message);
      }
      if (live) timer = setTimeout(fetchData, 15000);
    }
    const start = setTimeout(fetchData, q ? 250 : 0);
    return () => {
      live = false;
      clearTimeout(start);
      clearTimeout(timer);
    };
  }, [u, v, tab, p, q, filter]);
  async function run(path, data, method = "POST") {
    if (busy) return;
    setBusy(true);
    try {
      await api(path, method, data);
      show(null);
      if (path.includes("settings")) await reload();
      refresh((n) => n + 1);
      notify("Changes saved");
      setTimeout(() => notify(""), 2500);
    } catch (e) {
      if (modal) show({ ...modal, err: e.message });
      else error(e.message);
    } finally {
      setBusy(false);
    }
  }
  async function detail(id) {
    try {
      const [m, h] = await Promise.all([
        api("/monitors/" + id),
        api("/monitors/" + id + "/results?size=15"),
      ]);
      show({ type: m.data.name, item: m.data, history: h.data });
    } catch (e) {
      error(e.message);
    }
  }
  if (u === undefined) return <div className="empty">Connecting…</div>;
  if (!u) return <Login reload={reload} />;
  const overview = tab === "Overview",
    monitors = tab === "Monitors" || overview;
  const add = admin && (
    <button className="primary" onClick={() => show({ type: "New monitor" })}>
      <Plus />
      Add monitor
    </button>
  );
  const { rows = [], meta = {}, o, clients = [] } = info || {};
  const hints = {
    Overview: "Current health and hourly results for the past day.",
    Monitors: "Manage scheduled website and API checks.",
    Incidents: "Track confirmed outages through recovery.",
    Notifications:
      "Outages, recoveries, certificate warnings and page changes.",
    People: "Manage clients and workspace access.",
    Delivery: "SMTP configuration and delivery attempts.",
    System: "Worker heartbeats and shared queue activity.",
    "Audit log": "Administrative actions in this workspace.",
  };
  return (
    <div className={"workspace " + (menu ? "expanded" : "")}>
      <nav>
        <Logo />
        <div className="org">
          <Layers />
          <div>
            {u.title}
            <small>{u.role} workspace</small>
          </div>
        </div>
        {nav.slice(0, admin ? 8 : 4).map(([t, Icon], i) => (
          <React.Fragment key={t}>
            {[0, 4].includes(i) && (
              <small className="section">
                {i ? "ADMINISTRATION" : "MONITORING"}
              </small>
            )}
            <button
              className={tab === t ? "selected" : ""}
              onClick={() => go(t)}
            >
              <Icon />
              {t}
            </button>
          </React.Fragment>
        ))}
        <div className="identity">
          <b>{u.email[0].toUpperCase()}</b>
          <div>
            {u.email}
            <small>{u.role}</small>
          </div>
          <button
            className="icon"
            title="Sign out"
            aria-label="Sign out"
            onClick={async () => {
              try {
                await api("/auth/logout", "POST", {});
                user(null);
                go("Overview");
              } catch (e) {
                error(e.message);
              }
            }}
          >
            <LogOut />
          </button>
        </div>
      </nav>
      {menu && (
        <button
          aria-label="Close menu"
          className="scrim"
          onClick={() => toggle(false)}
        />
      )}
      <main>
        <div className="top">
          <button
            className="mobile icon"
            aria-label="Open menu"
            onClick={() => toggle(true)}
          >
            <Menu />
          </button>
          <span>Workspace</span>
          <ChevronRight />
          {tab}
          <div />
          <small>{info ? "Updated " + info.time : "Loading…"}</small>
          <button
            title="Refresh"
            aria-label="Refresh"
            className="icon"
            onClick={() => refresh(v + 1)}
          >
            <RefreshCw />
          </button>
          <button
            title="Notifications"
            aria-label="View notifications"
            className="icon"
            onClick={() => go("Notifications")}
          >
            <Bell />
          </button>
        </div>
        <section className="content">
          <header className="title">
            <div>
              <h1>{tab}</h1>
              <p>{hints[tab]}</p>
            </div>
            {monitors && add}
          </header>
          {err && (
            <div role="alert">
              {err} <button onClick={() => refresh(v + 1)}>Retry</button>
            </div>
          )}
          {o && <Summary o={o} go={go} />}
          {tab === "People" && (
            <article>
              <header>
                <h2>Clients</h2>
                <button onClick={() => show({ type: "Add client" })}>
                  <Plus />
                  Add client
                </button>
              </header>
              <p>
                {clients.map((c) => c.name).join(" · ") || "No clients yet."}
              </p>
            </article>
          )}
          {tab === "Delivery" && (
            <article>
              <header>
                <h2>Email alerts</h2>
                {badge(u.notify ? "Enabled" : "Disabled")}
              </header>
              <form
                className="row"
                onSubmit={(e) => {
                  e.preventDefault();
                  run("/settings/email", {
                    notify: formData(e).notify || null,
                  });
                }}
              >
                <Field
                  label="Internal recipient"
                  type="email"
                  name="notify"
                  defaultValue={u.notify || ""}
                  placeholder="alerts@company.com"
                />
                <button disabled={!u.smtp}>Test & save</button>
                {u.notify && (
                  <button
                    type="button"
                    onClick={() => run("/settings/email", { notify: null })}
                  >
                    Disable
                  </button>
                )}
              </form>
              <p>
                {u.smtp
                  ? "Saving verifies the SMTP connection."
                  : "Set SMTP_HOST and SMTP_FROM to enable email."}
              </p>
            </article>
          )}
          {!info ? (
            <article>
              <Empty text="Loading workspace…" />
            </article>
          ) : tab === "System" ? (
            <article>
              <h2>Active processes</h2>
              {Object.entries({
                Workers: rows.workers,
                Schedulers: rows.schedulers,
                ...rows.queues,
              }).map(([k, v]) => (
                <div className="line" key={k}>
                  <span>{k}</span>
                  <b>{v}</b>
                </div>
              ))}
            </article>
          ) : (
            <article className="table">
              <header>
                <h2>
                  {monitors
                    ? "Monitors"
                    : tab === "People"
                      ? "Users"
                      : tab === "Delivery"
                        ? "Delivery history"
                        : tab}{" "}
                  <small>{meta.total}</small>
                </h2>
                {overview ? (
                  <button className="link" onClick={() => go("Monitors")}>
                    View all <ArrowRight />
                  </button>
                ) : tab === "Monitors" ? (
                  <div className="row">
                    <label className="search">
                      <Search />
                      <input
                        placeholder="Search monitors"
                        aria-label="Search monitors"
                        value={q}
                        onChange={(e) => {
                          query(e.target.value);
                          num(1);
                        }}
                      />
                    </label>
                    <select
                      value={filter}
                      aria-label="Filter health"
                      onChange={(e) => {
                        filterBy(e.target.value);
                        num(1);
                      }}
                    >
                      <option value="">All statuses</option>
                      {Object.keys(colors).map((s) => (
                        <option key={s}>{s}</option>
                      ))}
                    </select>
                  </div>
                ) : tab === "People" ? (
                  <button onClick={() => show({ type: "Add user" })}>
                    <Plus />
                    Add user
                  </button>
                ) : null}
              </header>
              {!rows.length ? (
                <Empty
                  text={
                    monitors && !filter && !q
                      ? "No monitors yet. Register a public website or API to start collecting results."
                      : "No records to display."
                  }
                />
              ) : monitors ? (
                <div className="scroll">
                  <table>
                    <thead>
                      <tr>
                        {[
                          "Name",
                          "Status",
                          "HTTP",
                          "Response",
                          "Last check",
                          "",
                        ].map((h) => (
                          <th key={h}>{h}</th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {rows.map((m) => (
                        <tr key={m._id} onClick={() => detail(m._id)}>
                          <td>
                            <button className="target">
                              <span>
                                {m.kind === "Website" ? <Globe2 /> : <Braces />}
                              </span>
                              <div>
                                {m.name}
                                <small>{new URL(m.url).hostname}</small>
                              </div>
                            </button>
                          </td>
                          <td>{badge(m.display)}</td>
                          <td>{m.last?.status ?? "—"}</td>
                          <td>{m.last ? m.last.ms + " ms" : "—"}</td>
                          <td>{when(m.lastAt)}</td>
                          <td>
                            <ChevronRight />
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                rows.map((r) => (
                  <div className="record" key={r._id}>
                    <div>
                      <b>{r.name || r.email || r.actor}</b>
                      <p>
                        {r.type || r.action || r.subject || r.role || r.reason}{" "}
                        {r.resolved && " · Resolved " + when(r.resolved)}{" "}
                        {r.attempts && " · Attempts " + r.attempts}
                      </p>
                      {r.notes?.length > 0 && (
                        <small>
                          {r.notes.at(-1).actor} · {r.notes.at(-1).note}
                        </small>
                      )}
                    </div>
                    {r.status && badge(r.status)}
                    <small>{when(r.at)}</small>
                    {tab === "People" && r.role !== "Admin" && (
                      <button
                        onClick={() =>
                          confirm("Revoke access for " + r.email + "?") &&
                          run("/users/" + r._id, {}, "DELETE")
                        }
                      >
                        Revoke
                      </button>
                    )}
                    {r.open && ["Admin", "Engineer"].includes(u.role) && (
                      <button
                        onClick={() => show({ type: "Update incident", r })}
                      >
                        Update
                      </button>
                    )}
                    {r.monitor && (
                      <button
                        aria-label="View monitor"
                        className="icon"
                        onClick={() => detail(r.monitor)}
                      >
                        <ChevronRight />
                      </button>
                    )}
                  </div>
                ))
              )}
              {!overview && meta.total > meta.size && (
                <footer>
                  <button
                    aria-label="Previous page"
                    disabled={p === 1}
                    onClick={() => num(p - 1)}
                  >
                    <ChevronLeft />
                  </button>
                  {p} / {Math.ceil(meta.total / meta.size)}
                  <button
                    aria-label="Next page"
                    disabled={p * meta.size >= meta.total}
                    onClick={() => num(p + 1)}
                  >
                    <ChevronRight />
                  </button>
                </footer>
              )}
            </article>
          )}
          <small className="foot">
            {Intl.DateTimeFormat().resolvedOptions().timeZone} · Refreshes every
            15 seconds
            {overview &&
              " · Pass rate excludes maintenance and unknown checks."}
          </small>
        </section>
      </main>
      {message && <div role="status">{message}</div>}
      {modal && (
        <Dialog title={modal.type} close={() => show(null)}>
          {modal.err && <div role="alert">{modal.err}</div>}
          <fieldset disabled={busy}>
            {modal.item ? (
              <Detail {...modal} user={u} run={run} show={show} />
            ) : modal.type === "Update incident" ? (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  run("/incidents/" + modal.r._id, formData(e));
                }}
              >
                <label>
                  Action
                  <select name="action">
                    <option>Acknowledge</option>
                    <option>Investigate</option>
                    <option>Resolve</option>
                  </select>
                </label>
                <Field
                  label="Internal note (required to resolve)"
                  name="note"
                />
                <button className="primary">Update incident</button>
              </form>
            ) : modal.type === "Add client" ? (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  run("/clients", formData(e));
                }}
              >
                <Field label="Client name" required name="name" />
                <button className="primary">Save client</button>
              </form>
            ) : modal.type === "Add user" ? (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  const d = formData(e);
                  run("/users", { ...d, clientId: d.clientId || null });
                }}
              >
                <Field label="Email" required name="email" type="email" />
                <Field
                  label="Password (12+ characters)"
                  required
                  minLength={12}
                  type="password"
                  name="password"
                  autoComplete="new-password"
                />
                <label>
                  Role
                  <select name="role">
                    <option>Client</option>
                    <option>Engineer</option>
                    <option>Support</option>
                  </select>
                </label>
                <label>
                  Client assignment (Client role only)
                  <select name="clientId">
                    <option value="">None</option>
                    {clients.map((c) => (
                      <option value={c._id} key={c._id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                </label>
                <button className="primary">Save user</button>
              </form>
            ) : (
              <Editor m={modal.m} clients={clients} run={run} />
            )}
          </fieldset>
        </Dialog>
      )}
    </div>
  );
}
createRoot(document.getElementById("root")).render(<App />);
