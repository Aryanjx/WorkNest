import { useEffect, useRef, useState } from "react";
import axios from "axios";
import { MessageSquare, Plus, LogOut, Send, Users, Hash, Building2 } from "lucide-react";

const API = import.meta.env.VITE_API_URL || "http://127.0.0.1:8000";
const client = axios.create({ baseURL: API });
function App() {
  const [token, setToken] = useState(localStorage.getItem("wn_token") || "");
  const [user, setUser] = useState(null);
  const [mode, setMode] = useState("login");
  const [auth, setAuth] = useState({ name: "", email: "", password: "" });
  const [orgs, setOrgs] = useState([]);
  const [org, setOrg] = useState(null);
  const [channels, setChannels] = useState([]);
  const [channel, setChannel] = useState(null);
  const [messages, setMessages] = useState([]);
  const [draft, setDraft] = useState("");
  const [workspaceName, setWorkspaceName] = useState("");
  const [channelName, setChannelName] = useState("");
  const [error, setError] = useState("");
  const bottom = useRef(null);

  const api = (path, config={}) => client.request({ url:path, ...config,
    headers:{ Authorization:`Bearer ${token}`, ...(config.headers || {}) } });

  async function authenticate(e) {
    e.preventDefault(); setError("");
    try {
      const path = mode === "login" ? "/api/auth/login" : "/api/auth/register";
      const { data } = await client.post(path, auth);
      localStorage.setItem("wn_token", data.access_token); setToken(data.access_token);
    } catch (err) { setError(err.response?.data?.detail || "Authentication failed"); }
  }
  async function loadWorkspace() {
    const me = await api("/api/auth/me"); setUser(me.data);
    const res = await api("/api/organizations"); setOrgs(res.data);
    if (res.data.length && !org) setOrg(res.data[0]);
  }
  useEffect(() => { if (token) loadWorkspace().catch(() => logout()); }, [token]);
  useEffect(() => {
    if (!org) return;
    api(`/api/organizations/${org.id}/channels`).then(r => {
      setChannels(r.data); setChannel(r.data[0] || null);
    }).catch(e => setError(e.response?.data?.detail || "Could not load channels"));
  }, [org?.id]);
  useEffect(() => {
    if (!org || !channel) return;
    api(`/api/organizations/${org.id}/channels/${channel.id}/messages`)
      .then(r => setMessages(r.data)).catch(() => setMessages([]));
  }, [org?.id, channel?.id]);
  useEffect(() => { bottom.current?.scrollIntoView({ behavior:"smooth" }); }, [messages]);

  function logout() {
    localStorage.removeItem("wn_token"); setToken(""); setUser(null); setOrg(null);
    setChannels([]); setMessages([]); setError("");
  }
  async function createWorkspace(e) {
    e.preventDefault(); if (!workspaceName.trim()) return;
    try { const {data}=await api("/api/organizations",{method:"POST",data:{name:workspaceName}});
      setOrgs([...orgs,data]); setOrg(data); setWorkspaceName(""); setError("");
    } catch(err) { setError(err.response?.data?.detail || "Could not create workspace"); }
  }
  async function createChannel(e) {
    e.preventDefault(); if (!channelName.trim() || !org) return;
    try { const {data}=await api(`/api/organizations/${org.id}/channels`,{method:"POST",data:{name:channelName}});
      setChannels([...channels,data]); setChannel(data); setChannelName(""); setError("");
    } catch(err) { setError(err.response?.data?.detail || "Could not create channel"); }
  }
  async function sendMessage(e) {
    e.preventDefault(); if (!draft.trim() || !org || !channel) return;
    try { const {data}=await api(`/api/organizations/${org.id}/channels/${channel.id}/messages`,{method:"POST",data:{content:draft}});
      setMessages([...messages,data]); setDraft("");
    } catch(err) { setError(err.response?.data?.detail || "Message failed"); }
  }

  if (!token) return <main className="auth-shell"><form className="auth-card" onSubmit={authenticate}>
    <div className="brand-mark"><Building2 size={24}/></div><h1>Welcome to WorkNest</h1>
    <p className="muted">A calmer place for teams to work together.</p>
    {mode==="register" && <input placeholder="Your name" value={auth.name} onChange={e=>setAuth({...auth,name:e.target.value})} required/>}
    <input type="email" placeholder="Work email" value={auth.email} onChange={e=>setAuth({...auth,email:e.target.value})} required/>
    <input type="password" placeholder="Password (8+ characters)" value={auth.password} onChange={e=>setAuth({...auth,password:e.target.value})} minLength="8" required/>
    {error && <p className="error">{error}</p>}
    <button className="primary wide">{mode==="login"?"Sign in":"Create account"}</button>
    <p className="switch">{mode==="login"?"New to WorkNest?":"Already have an account?"} <a onClick={()=>setMode(mode==="login"?"register":"login")}>{mode==="login"?"Create account":"Sign in"}</a></p>
  </form></main>;

  return <div className="app">
    <aside className="rail"><div className="logo"><Building2/></div><div className="rail-spacer"/><button title="Log out" onClick={logout}><LogOut/></button></aside>
    <aside className="sidebar">
      <div className="workspace-head"><div><small>WORKSPACE</small><h2>{org?.name || "Your teams"}</h2></div></div>
      <div className="section-title"><span>Workspaces</span></div>
      <div className="workspace-list">{orgs.map(o=><button className={`workspace ${org?.id===o.id?"active":""}`} key={o.id} onClick={()=>setOrg(o)}><span className="workspace-icon">{o.name[0]?.toUpperCase()}</span>{o.name}</button>)}</div>
      <form className="inline-create" onSubmit={createWorkspace}><input value={workspaceName} onChange={e=>setWorkspaceName(e.target.value)} placeholder="New workspace"/><button title="Create workspace"><Plus size={16}/></button></form>
      {org && <>
        <div className="section-title channels-title"><span>Channels</span><span>{channels.length}</span></div>
        {channels.map(c=><button key={c.id} className={`channel ${channel?.id===c.id?"selected":""}`} onClick={()=>setChannel(c)}><Hash size={16}/>{c.name}</button>)}
        {(org.role==="OWNER" || org.role==="ADMIN") && <form className="inline-create" onSubmit={createChannel}><input value={channelName} onChange={e=>setChannelName(e.target.value)} placeholder="Add channel"/><button title="Add channel"><Plus size={16}/></button></form>}
      </>}
      <div className="profile"><div className="avatar">{user?.name?.[0]?.toUpperCase()}</div><div><b>{user?.name}</b><small>{user?.email}</small></div></div>
    </aside>
    <main className="chat">
      {!org ? <div className="empty"><Building2 size={42}/><h2>Create your first workspace</h2><p>Use the field in the sidebar to get your team started.</p></div> :
      !channel ? <div className="empty"><MessageSquare size={42}/><h2>No channels yet</h2><p>Create a channel to start a conversation.</p></div> :
      <>
        <header className="chat-header"><div><h2><Hash size={19}/>{channel.name}</h2><p>{channel.description || "Team conversation"}</p></div><div className="member-pill"><Users size={16}/>{org.role}</div></header>
        <section className="messages">
          {messages.length===0 ? <div className="empty"><MessageSquare size={38}/><h3>This is the beginning of #{channel.name}</h3><p>Send the first message to your team.</p></div> :
          messages.map(m=><article className="message" key={m.id}><div className="avatar">{m.author?.[0]?.toUpperCase()}</div><div><div className="message-meta"><b>{m.author}</b><time>{new Date(m.created_at).toLocaleString()}</time></div><p>{m.content}</p></div></article>)}
          <div ref={bottom}/>
        </section>
        <form className="composer" onSubmit={sendMessage}><input value={draft} onChange={e=>setDraft(e.target.value)} placeholder={`Message #${channel.name}`} maxLength="5000"/><button className="primary" disabled={!draft.trim()}><Send size={17}/></button></form>
      </>}
      {error && <div className="toast" onClick={()=>setError("")}>{error} ×</div>}
    </main>
  </div>;
}
export default App;
