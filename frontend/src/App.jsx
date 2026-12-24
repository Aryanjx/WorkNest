
import {
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";

import axios from "axios";

import {
  Building2,
  Hash,
  LogOut,
  MessageSquare,
  Plus,
  Send,
  Users,
  Settings,
  Copy,
  X,
  Shield,
  UserRound,
  RefreshCw,
} from "lucide-react";


const API =
  import.meta.env.VITE_API_URL ||
  "http://127.0.0.1:8000";

const client = axios.create({
  baseURL: API,
});

const roleLabel = (role) =>
  role
    ? role[0] + role.slice(1).toLowerCase()
    : "Member";


function App() {
  const [token, setToken] = useState(
    localStorage.getItem("wn_token") || ""
  );

  const [user, setUser] = useState(null);
  const [mode, setMode] = useState("login");

  const [auth, setAuth] = useState({
    name: "",
    email: "",
    password: "",
  });

  const [orgs, setOrgs] = useState([]);
  const [org, setOrg] = useState(null);

  const [channels, setChannels] = useState([]);
  const [channel, setChannel] = useState(null);

  const [messages, setMessages] = useState([]);
  const [members, setMembers] = useState([]);

  const [draft, setDraft] = useState("");
  const [workspaceName, setWorkspaceName] = useState("");
  const [channelName, setChannelName] = useState("");

  const [inviteEmail, setInviteEmail] = useState("");
  const [inviteRole, setInviteRole] = useState("MEMBER");
  const [inviteLink, setInviteLink] = useState("");
  const [transferUserId, setTransferUserId] = useState("");

  const [view, setView] = useState("chat");

  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const [socketStatus, setSocketStatus] = useState(
    "disconnected"
  );

  const [inviteToken] = useState(
    () =>
      new URLSearchParams(window.location.search)
        .get("invite") || ""
  );

  const bottom = useRef(null);
  const socketRef = useRef(null);
  const reconnectRef = useRef(null);


  const api = useCallback(
    (path, config = {}) =>
      client.request({
        url: path,
        ...config,
        headers: {
          Authorization: `Bearer ${token}`,
          ...(config.headers || {}),
        },
      }),
    [token]
  );


  const refreshOrganizations = useCallback(
    async (preferredId = null) => {
      const response = await api(
        "/api/organizations"
      );

      setOrgs(response.data);

      const selected =
        response.data.find(
          (item) => item.id === preferredId
        ) ||
        response.data[0] ||
        null;

      setOrg(selected);
    },
    [api]
  );


  const refreshMembers = useCallback(
    async () => {
      if (!org) return;

      const response = await api(
        `/api/organizations/${org.id}/members`
      );

      setMembers(response.data);
    },
    [api, org?.id]
  );


  // ---------------- AUTHENTICATION ----------------

  async function authenticate(event) {
    event.preventDefault();
    setError("");

    try {
      const path =
        mode === "login"
          ? "/api/auth/login"
          : "/api/auth/register";

      const { data } = await client.post(
        path,
        auth
      );

      localStorage.setItem(
        "wn_token",
        data.access_token
      );

      setToken(data.access_token);

    } catch (err) {
      setError(
        err.response?.data?.detail ||
        "Authentication failed"
      );
    }
  }


  useEffect(() => {
    if (!token) return;

    let cancelled = false;

    async function load() {
      try {
        const me = await api("/api/auth/me");

        if (cancelled) return;

        setUser(me.data);

        await refreshOrganizations();

      } catch {
        if (!cancelled) logout();
      }
    }

    load();

    return () => {
      cancelled = true;
    };

    // Load once when the authenticated token changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token]);


  // ---------------- INVITATION ACCEPTANCE ----------------

  useEffect(() => {
    if (!token || !inviteToken) return;

    let cancelled = false;

    async function acceptInvite() {
      try {
        const { data } = await api(
          "/api/invitations/accept",
          {
            method: "POST",
            data: {
              token: inviteToken,
            },
          }
        );

        if (cancelled) return;

        window.history.replaceState(
          {},
          "",
          window.location.pathname
        );

        setNotice(
          `You joined ${
            data.organization_name || "the workspace"
          }.`
        );

        await refreshOrganizations(
          data.organization_id
        );

      } catch (err) {
        if (!cancelled) {
          setError(
            err.response?.data?.detail ||
            "Could not accept invitation"
          );
        }
      }
    }

    acceptInvite();

    return () => {
      cancelled = true;
    };

  }, [
    token,
    inviteToken,
    api,
    refreshOrganizations,
  ]);


  // ---------------- LOAD WORKSPACE DATA ----------------

  useEffect(() => {
    if (!org) {
      setChannels([]);
      setChannel(null);
      setMembers([]);
      return;
    }

    let cancelled = false;

    api(
      `/api/organizations/${org.id}/channels`
    )
      .then((response) => {
        if (cancelled) return;

        setChannels(response.data);

        setChannel((current) =>
          response.data.find(
            (item) => item.id === current?.id
          ) ||
          response.data[0] ||
          null
        );
      })
      .catch((err) => {
        if (!cancelled) {
          setError(
            err.response?.data?.detail ||
            "Could not load channels"
          );
        }
      });


    api(
      `/api/organizations/${org.id}/members`
    )
      .then((response) => {
        if (!cancelled) {
          setMembers(response.data);
        }
      })
      .catch(() => {});


    return () => {
      cancelled = true;
    };

  }, [org?.id, api]);


  // ---------------- LOAD MESSAGE HISTORY ----------------

  useEffect(() => {
    if (!org || !channel) {
      setMessages([]);
      return;
    }

    let cancelled = false;

    api(
      `/api/organizations/${org.id}/channels/${channel.id}/messages`
    )
      .then((response) => {
        if (!cancelled) {
          setMessages(response.data);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setMessages([]);
        }
      });

    return () => {
      cancelled = true;
    };

  }, [org?.id, channel?.id, api]);


  // ---------------- WEBSOCKET CONNECTION ----------------

  useEffect(() => {
    if (!token || !org || !channel) {
      return undefined;
    }

    let disposed = false;
    let retryDelay = 1200;

    const connect = () => {
      if (disposed) return;

      const wsBase = API.replace(
        /^http/,
        "ws"
      );

      const socket = new WebSocket(
        `${wsBase}/ws/organizations/${org.id}/channels/${channel.id}?token=${encodeURIComponent(token)}`
      );

      socketRef.current = socket;

      socket.onopen = () => {
        retryDelay = 1200;
        setSocketStatus("connected");
      };

      socket.onmessage = (event) => {
        try {
          const incoming = JSON.parse(
            event.data
          );

          setMessages((current) =>
            current.some(
              (item) => item.id === incoming.id
            )
              ? current
              : [...current, incoming]
          );

        } catch {
          // Ignore malformed socket payloads.
        }
      };

      socket.onerror = () => {
        setSocketStatus("disconnected");
      };

      socket.onclose = () => {
        setSocketStatus("disconnected");

        if (!disposed) {
          reconnectRef.current =
            window.setTimeout(
              connect,
              retryDelay
            );

          retryDelay = Math.min(
            retryDelay * 1.7,
            10000
          );
        }
      };
    };

    setSocketStatus("connecting");

    connect();

    return () => {
      disposed = true;

      window.clearTimeout(
        reconnectRef.current
      );

      if (socketRef.current) {
        socketRef.current.close();
        socketRef.current = null;
      }
    };

  }, [
    token,
    org?.id,
    channel?.id,
  ]);


  useEffect(() => {
    bottom.current?.scrollIntoView({
      behavior: "smooth",
    });
  }, [messages]);


  // ---------------- LOGOUT ----------------

  function logout() {
    if (socketRef.current) {
      socketRef.current.close();
    }

    localStorage.removeItem("wn_token");

    setToken("");
    setUser(null);
    setOrg(null);
    setOrgs([]);
    setChannels([]);
    setMessages([]);
    setMembers([]);
    setError("");
    setNotice("");
  }


  // ---------------- WORKSPACE CREATION ----------------

  async function createWorkspace(event) {
    event.preventDefault();

    if (!workspaceName.trim()) return;

    try {
      const { data } = await api(
        "/api/organizations",
        {
          method: "POST",
          data: {
            name: workspaceName,
          },
        }
      );

      setWorkspaceName("");

      await refreshOrganizations(data.id);

      setNotice("Workspace created.");

    } catch (err) {
      setError(
        err.response?.data?.detail ||
        "Could not create workspace"
      );
    }
  }


  // ---------------- CHANNEL CREATION ----------------

  async function createChannel(event) {
    event.preventDefault();

    if (!channelName.trim() || !org) return;

    try {
      const { data } = await api(
        `/api/organizations/${org.id}/channels`,
        {
          method: "POST",
          data: {
            name: channelName,
          },
        }
      );

      setChannels((current) => [
        ...current,
        data,
      ]);

      setChannel(data);
      setChannelName("");

      setNotice("Channel created.");

    } catch (err) {
      setError(
        err.response?.data?.detail ||
        "Could not create channel"
      );
    }
  }


  // ---------------- SEND MESSAGE ----------------

  async function sendMessage(event) {
    event.preventDefault();

    const content = draft.trim();

    if (!content || !org || !channel) return;

    const socket = socketRef.current;

    if (
      socket?.readyState === WebSocket.OPEN
    ) {
      socket.send(content);
      setDraft("");
      return;
    }

    try {
      const { data } = await api(
        `/api/organizations/${org.id}/channels/${channel.id}/messages`,
        {
          method: "POST",
          data: {
            content,
          },
        }
      );

      setMessages((current) =>
        current.some(
          (item) => item.id === data.id
        )
          ? current
          : [...current, data]
      );

      setDraft("");

    } catch (err) {
      setError(
        err.response?.data?.detail ||
        "Message failed"
      );
    }
  }


  // ---------------- INVITATIONS ----------------

  async function createInvitation(event) {
    event.preventDefault();

    if (!org || !inviteEmail.trim()) return;

    try {
      const { data } = await api(
        `/api/organizations/${org.id}/invitations`,
        {
          method: "POST",
          data: {
            email: inviteEmail,
            role: inviteRole,
          },
        }
      );

      const link =
        `${window.location.origin}/?invite=${encodeURIComponent(data.token)}`;

      setInviteLink(link);
      setInviteEmail("");

      setNotice(
        `Invitation created for ${data.email}. Share the invitation link with them.`
      );

    } catch (err) {
      setError(
        err.response?.data?.detail ||
        "Could not create invitation"
      );
    }
  }


  async function copyInvite() {
    try {
      await navigator.clipboard.writeText(
        inviteLink
      );

      setNotice("Invitation link copied.");

    } catch {
      setError(
        "Clipboard access failed. Copy the invitation link manually."
      );
    }
  }


  // ---------------- MEMBER MANAGEMENT ----------------

  async function changeRole(member, role) {
    try {
      await api(
        `/api/organizations/${org.id}/members/${member.id}?role=${role}`,
        {
          method: "PATCH",
        }
      );

      await refreshMembers();

      setNotice(
        `${member.name}'s role was updated.`
      );

    } catch (err) {
      setError(
        err.response?.data?.detail ||
        "Could not update role"
      );
    }
  }


  async function removeMember(member) {
    if (
      !window.confirm(
        `Remove ${member.name} from ${org.name}?`
      )
    ) {
      return;
    }

    try {
      await api(
        `/api/organizations/${org.id}/members/${member.id}`,
        {
          method: "DELETE",
        }
      );

      await refreshMembers();

      setNotice(
        `${member.name} was removed from the workspace.`
      );

    } catch (err) {
      setError(
        err.response?.data?.detail ||
        "Could not remove member"
      );
    }
  }


  // ---------------- AUTH SCREEN ----------------


async function leaveWorkspace() {
  if (!org || org.role === "OWNER") return;

  const confirmed = window.confirm(
    `Are you sure you want to leave ${org.name}? You will lose access to its channels and messages.`
  );

  if (!confirmed) return;

  try {
    await api(`/api/organizations/${org.id}/leave`, {
      method: "DELETE",
    });

    setNotice(`You left ${org.name}.`);
    setView("chat");
    setChannel(null);
    setInviteLink("");
    await refreshOrganizations();
  } catch (err) {
    setError(err.response?.data?.detail || "Could not leave workspace");
  }
}

async function deleteWorkspace() {
  if (!org || org.role !== "OWNER") return;

  const confirmed = window.confirm(
    `PERMANENTLY DELETE "${org.name}"?\n\nThis will delete all its channels, messages, invitations and memberships. This cannot be undone.`
  );

  if (!confirmed) return;

  const confirmation = window.prompt(
    `Type ${org.name} to confirm permanent deletion:`
  );

  if (confirmation !== org.name) {
    setNotice("Workspace deletion cancelled.");
    return;
  }

  try {
    await api(`/api/organizations/${org.id}`, {
      method: "DELETE",
    });

    setNotice(`${org.name} was permanently deleted.`);
    setView("chat");
    setChannel(null);
    setInviteLink("");
    await refreshOrganizations();
  } catch (err) {
    setError(err.response?.data?.detail || "Could not delete workspace");
  }
}

async function transferOwnership() {
  if (!org || org.role !== "OWNER" || !transferUserId) return;

  const selectedMember = members.find(
    (member) => String(member.id) === String(transferUserId)
  );

  if (!selectedMember || selectedMember.role !== "ADMIN") {
    setError("Select an existing Admin first.");
    return;
  }

  const confirmed = window.confirm(
    `Transfer ownership of ${org.name} to ${selectedMember.name}? You will become an Admin.`
  );

  if (!confirmed) return;

  try {
    await api(
      `/api/organizations/${org.id}/transfer-ownership?member_user_id=${transferUserId}`,
      { method: "POST" }
    );

    setTransferUserId("");
    await refreshOrganizations(org.id);
    await refreshMembers();
    setNotice(`Ownership transferred to ${selectedMember.name}.`);
  } catch (err) {
    setError(err.response?.data?.detail || "Could not transfer ownership");
  }
}

  if (!token) {
    return (
      <main className="auth-shell">
        <form
          className="auth-card"
          onSubmit={authenticate}
        >
          <div className="brand-mark">
            <Building2 size={24} />
          </div>

          <h1>Welcome to WorkNest</h1>

          <p className="muted">
            A calmer place for teams to work together.
          </p>

          {inviteToken && (
            <div className="invite-banner">
              You have a workspace invitation.
              Sign in or create an account using
              the invited email address to accept it.
            </div>
          )}

          {mode === "register" && (
            <input
              placeholder="Your name"
              value={auth.name}
              onChange={(e) =>
                setAuth({
                  ...auth,
                  name: e.target.value,
                })
              }
              required
            />
          )}

          <input
            type="email"
            placeholder="Work email"
            value={auth.email}
            onChange={(e) =>
              setAuth({
                ...auth,
                email: e.target.value,
              })
            }
            required
          />

          <input
            type="password"
            placeholder="Password (8+ characters)"
            value={auth.password}
            onChange={(e) =>
              setAuth({
                ...auth,
                password: e.target.value,
              })
            }
            minLength="8"
            required
          />

          {error && (
            <p className="error">{error}</p>
          )}

          <button className="primary wide">
            {mode === "login"
              ? "Sign in"
              : "Create account"}
          </button>

          <p className="switch">
            {mode === "login"
              ? "New to WorkNest?"
              : "Already have an account?"}

            {" "}

            <a
              onClick={() =>
                setMode(
                  mode === "login"
                    ? "register"
                    : "login"
                )
              }
            >
              {mode === "login"
                ? "Create account"
                : "Sign in"}
            </a>
          </p>
        </form>
      </main>
    );
  }


  const canManage =
    org?.role === "OWNER" ||
    org?.role === "ADMIN";

  const isOwner =
    org?.role === "OWNER";


  // ---------------- MAIN APPLICATION ----------------

  return (
    <div className="app">

      <aside className="rail">
        <div className="logo">
          <Building2 />
        </div>

        <div className="rail-spacer" />

        <button
          title="Log out"
          onClick={logout}
        >
          <LogOut />
        </button>
      </aside>


      <aside className="sidebar">

        <div className="workspace-head">
          <div>
            <small>WORKSPACE</small>
            <h2>{org?.name || "Your teams"}</h2>
          </div>
        </div>


        <div className="section-title">
          <span>Workspaces</span>
        </div>


        <div className="workspace-list">
          {orgs.map((item) => (
            <button
              className={`workspace ${
                org?.id === item.id
                  ? "active"
                  : ""
              }`}
              key={item.id}
              onClick={() => {
                setOrg(item);
                setView("chat");
                setInviteLink("");
              }}
            >
              <span className="workspace-icon">
                {item.name[0]?.toUpperCase()}
              </span>

              {item.name}
            </button>
          ))}
        </div>


        <form
          className="inline-create"
          onSubmit={createWorkspace}
        >
          <input
            value={workspaceName}
            onChange={(e) =>
              setWorkspaceName(e.target.value)
            }
            placeholder="New workspace"
          />

          <button title="Create workspace">
            <Plus size={16} />
          </button>
        </form>


        {org && (
          <>

            <div className="section-title channels-title">
              <span>Channels</span>
              <span>{channels.length}</span>
            </div>


            {channels.map((item) => (
              <button
                key={item.id}
                className={`channel ${
                  channel?.id === item.id &&
                  view === "chat"
                    ? "selected"
                    : ""
                }`}
                onClick={() => {
                  setChannel(item);
                  setView("chat");
                }}
              >
                <Hash size={16} />
                {item.name}
              </button>
            ))}


            {canManage && (
              <form
                className="inline-create"
                onSubmit={createChannel}
              >
                <input
                  value={channelName}
                  onChange={(e) =>
                    setChannelName(e.target.value)
                  }
                  placeholder="Add channel"
                />

                <button title="Add channel">
                  <Plus size={16} />
                </button>
              </form>
            )}


            <div className="section-title channels-title">
              <span>Workspace</span>
            </div>


            <button
              className={`channel ${
                view === "members"
                  ? "selected"
                  : ""
              }`}
              onClick={() => {
                setView("members");
                refreshMembers().catch(() => {});
              }}
            >
              <Users size={16} />
              Members
            </button>


            <button
              className={`channel ${
                view === "settings"
                  ? "selected"
                  : ""
              }`}
              onClick={() => setView("settings")}
            >
              <Settings size={16} />
              Settings
            </button>

          </>
        )}


        <div className="profile">
          <div className="avatar">
            {user?.name?.[0]?.toUpperCase()}
          </div>

          <div>
            <b>{user?.name}</b>
            <small>{user?.email}</small>
          </div>
        </div>

      </aside>


      <main className="chat">

        {view === "members" && org ? (

          <>
            <header className="chat-header">
              <div>
                <h2>
                  <Users size={19} />
                  Members
                </h2>

                <p>
                  People who belong to {org.name}
                </p>
              </div>

              <div className="member-pill">
                {members.length} members
              </div>
            </header>


            <section className="content-panel">

              {canManage && (
                <form
                  className="invite-form"
                  onSubmit={createInvitation}
                >
                  <div>
                    <h3>Invite a teammate</h3>

                    <p>
                      Generate a secure, single-use
                      invitation link that expires in
                      7 days.
                    </p>
                  </div>

                  <input
                    type="email"
                    placeholder="teammate@company.com"
                    value={inviteEmail}
                    onChange={(e) =>
                      setInviteEmail(e.target.value)
                    }
                    required
                  />

                  <select
                    value={inviteRole}
                    onChange={(e) =>
                      setInviteRole(e.target.value)
                    }
                  >
                    <option value="MEMBER">
                      Member
                    </option>

                    {isOwner && (
                      <option value="ADMIN">
                        Admin
                      </option>
                    )}
                  </select>

                  <button className="primary">
                    <Plus size={16} />
                    Create invite
                  </button>


                  {inviteLink && (
                    <div className="invite-link">
                      <input
                        readOnly
                        value={inviteLink}
                      />

                      <button
                        type="button"
                        className="secondary"
                        onClick={copyInvite}
                      >
                        <Copy size={15} />
                        Copy link
                      </button>
                    </div>
                  )}

                </form>
              )}


              <div className="member-list-head">
                <h3>Workspace members</h3>

                <button
                  className="icon-button"
                  onClick={() =>
                    refreshMembers().catch(() => {})
                  }
                  title="Refresh members"
                >
                  <RefreshCw size={16} />
                </button>
              </div>


              <div className="member-list">

                {members.map((member) => (
                  <div
                    className="member-row"
                    key={member.id}
                  >
                    <div className="avatar">
                      {member.name?.[0]?.toUpperCase()}
                    </div>

                    <div className="member-info">
                      <b>{member.name}</b>
                      <small>{member.email}</small>
                    </div>


                    <span
                      className={`role-tag role-${member.role.toLowerCase()}`}
                    >
                      {member.role === "OWNER"
                        ? <Shield size={13} />
                        : <UserRound size={13} />}

                      {roleLabel(member.role)}
                    </span>


                    <div className="member-actions">

                      {isOwner &&
                        member.role !== "OWNER" && (
                          <select
                            aria-label={`Change ${member.name}'s role`}
                            value={member.role}
                            onChange={(e) =>
                              changeRole(
                                member,
                                e.target.value
                              )
                            }
                          >
                            <option value="MEMBER">
                              Member
                            </option>

                            <option value="ADMIN">
                              Admin
                            </option>
                          </select>
                        )}


                      {canManage &&
                        member.role !== "OWNER" &&
                        member.id !== user?.id && (
                          <button
                            className="danger-ghost"
                            onClick={() =>
                              removeMember(member)
                            }
                          >
                            Remove
                          </button>
                        )}

                    </div>
                  </div>
                ))}


                {!members.length && (
                  <p className="muted">
                    No members found.
                  </p>
                )}

              </div>
            </section>
          </>



) : view === "settings" && org ? (
  <>
    <header className="chat-header">
      <div>
        <h2><Settings size={19} />Workspace settings</h2>
        <p>Manage your workspace and membership</p>
      </div>
    </header>

    <section className="content-panel settings-panel">
      <div>
        <small>WORKSPACE NAME</small>
        <h3>{org.name}</h3>
      </div>

      <div>
        <small>YOUR ROLE</small>
        <h3>{roleLabel(org.role)}</h3>
      </div>

      <div>
        <small>MEMBERS</small>
        <h3>{members.length}</h3>
      </div>

      <div className="workspace-actions">
        <h3>Workspace management</h3>
        <p className="muted">
          Manage ownership, leave the workspace, or delete it.
        </p>

        {org.role === "OWNER" && (
          <div className="workspace-action">
            <h4>Transfer ownership</h4>
            <p className="muted">
              Transfer ownership to an existing Admin. You will become an Admin.
            </p>

            <select
              value={transferUserId}
              onChange={(e) => setTransferUserId(e.target.value)}
            >
              <option value="">Select an Admin</option>
              {members
                .filter((member) => member.role === "ADMIN")
                .map((member) => (
                  <option key={member.id} value={member.id}>
                    {member.name} ({member.email})
                  </option>
                ))}
            </select>

            <button
              className="primary"
              disabled={!transferUserId}
              onClick={transferOwnership}
            >
              Transfer ownership
            </button>
          </div>
        )}

        {org.role !== "OWNER" && (
          <div className="workspace-action">
            <h4>Leave workspace</h4>
            <p className="muted">
              Remove yourself from this workspace.
            </p>

            <button className="danger-ghost" onClick={leaveWorkspace}>
              Leave workspace
            </button>
          </div>
        )}

        {org.role === "OWNER" && (
          <div className="workspace-action danger-zone">
            <h4>Delete workspace</h4>
            <p className="muted">
              Permanently delete this workspace and all associated data.
              This action cannot be undone.
            </p>

            <button className="danger-ghost" onClick={deleteWorkspace}>
              Delete workspace permanently
            </button>
          </div>
        )}
      </div>
    </section>
  </>

        ) : !org ? (

          <div className="empty">
            <Building2 size={42} />
            <h2>Create your first workspace</h2>
            <p>
              Use the field in the sidebar to get
              your team started.
            </p>
          </div>


        ) : !channel ? (

          <div className="empty">
            <MessageSquare size={42} />
            <h2>No channels yet</h2>
            <p>
              Create a channel to start a conversation.
            </p>
          </div>


        ) : (

          <>

            <header className="chat-header">
              <div>
                <h2>
                  <Hash size={19} />
                  {channel.name}
                </h2>

                <p>
                  {channel.description ||
                    "Team conversation"}
                </p>
              </div>

              <div className="member-pill">
                <span
                  className={`connection-dot ${socketStatus}`}
                />

                {socketStatus === "connected"
                  ? "Live"
                  : socketStatus === "connecting"
                    ? "Connecting"
                    : "Offline"}

                <Users size={16} />
                {org.role}
              </div>
            </header>


            <section className="messages">

              {messages.length === 0 ? (

                <div className="empty">
                  <MessageSquare size={38} />

                  <h3>
                    This is the beginning of #{channel.name}
                  </h3>

                  <p>
                    Send the first message to your team.
                  </p>
                </div>

              ) : (

                messages.map((message) => (
                  <article
                    className="message"
                    key={message.id}
                  >
                    <div className="avatar">
                      {message.author?.[0]?.toUpperCase()}
                    </div>

                    <div>
                      <div className="message-meta">
                        <b>{message.author}</b>

                        <time>
                          {new Date(
                            message.created_at
                          ).toLocaleString()}
                        </time>
                      </div>

                      <p>{message.content}</p>
                    </div>
                  </article>
                ))

              )}

              <div ref={bottom} />

            </section>


            <form
              className="composer"
              onSubmit={sendMessage}
            >
              <input
                value={draft}
                onChange={(e) =>
                  setDraft(e.target.value)
                }
                placeholder={`Message #${channel.name}`}
                maxLength="5000"
              />

              <button
                className="primary"
                disabled={!draft.trim()}
              >
                <Send size={17} />
              </button>
            </form>

          </>

        )}


        {(error || notice) && (
          <div
            className={`toast ${
              error
                ? "toast-error"
                : "toast-success"
            }`}
            onClick={() => {
              setError("");
              setNotice("");
            }}
          >
            {error || notice}
            <X size={14} />
          </div>
        )}

      </main>

    </div>
  );
}


export default App;
