import React, { useEffect, useState } from 'react';
import { api, setSession } from './api';
import { Field, Notice, roles, useAction } from './ui';
import { Dashboard, GrievanceList, SubmitGrievance, GrievanceDetail, Notifications } from './pages';
import { Users, Routing, Holidays, Packages, TestClock, Management, Reports } from './admin';

const navigation = user => [
  ...(user.role === 'admin' ? [['/admin/reports', 'Reports', 'R']] : []),
  ['/dashboard', 'Overview', '◫'], ['/grievances', user.role === 'contractor' ? 'My Grievances' : user.role === 'admin' ? 'All Grievances' : 'Assigned Grievances', '▤'],
  ...(user.role === 'contractor' ? [['/submit', 'Submit Grievance', '+']] : []), ['/notifications', 'Notifications', '◉'],
  ...(user.role === 'admin' ? [['/admin/users', 'Users', '♙'], ['/admin/packages', 'Packages & Companies', '▦'], ['/admin/management', 'Admin Management', '⚙'], ['/admin/routing', 'Routing Rules', '⇄'], ['/admin/holidays', 'Holidays', '□'], ['/admin/test-clock', 'Test Clock', '◷']] : [])
];
function Login({ onLogin, message }) {
  const action = useAction();
  return <div className="login-page"><section className="login-story"><div className="brand"><span className="brand-mark">↗</span><span>The Clear Path<small>RODIC CONSULTANTS</small></span></div><div><p className="eyebrow">ACCOUNTABILITY. TRANSPARENCY. RESOLUTION.</p><h1>A clear path<br />to resolution.</h1><p className="lead">One place to raise concerns, track progress and move projects forward.</p><div className="login-points"><p>01 <span>Every grievance, accounted for.</span></p><p>02 <span>Clear ownership. Defined timelines.</span></p><p>03 <span>Secure communication, end to end.</span></p></div></div><small>Contractor Grievance Redressal System</small></section><main className="login-form"><p className="eyebrow">WELCOME BACK</p><h2>Sign in to your workspace</h2><p className="muted">Use the account provided by your administrator.</p><Notice error={action.error || message} /><form onSubmit={e => { e.preventDefault(); const form = new FormData(e.currentTarget); action.run(async () => { const result = await api('/auth/login', { method: 'POST', body: { email: form.get('email'), password: form.get('password') } }); onLogin(result); }, ''); }}><Field label="Email address" name="email" type="email" required autoComplete="username" placeholder="you@organisation.in" /><Field label="Password" name="password" type="password" required maxLength={128} autoComplete="current-password" /><button disabled={action.busy} className="full">{action.busy ? 'Signing in…' : 'Sign in →'}</button></form><p className="login-help">Need access or help signing in?<br />Contact your project administrator.</p><p className="fine">For your security, refreshing this page requires you to sign in again.</p></main></div>;
}
export default function App() {
  useEffect(() => {
    const skip = event => {
      if (!event.target.closest('a.skip')) return;
      event.preventDefault();
      const main = document.getElementById('main');
      if (main) { main.tabIndex = -1; main.focus(); }
    };
    document.addEventListener('click', skip);
    return () => document.removeEventListener('click', skip);
  }, []);
  const [user, setUser] = useState(null), [path, setPath] = useState(location.hash.slice(1) || '/dashboard'), [message, setMessage] = useState(''), [menu, setMenu] = useState(false), [logoutError, setLogoutError] = useState('');
  useEffect(() => { const changed = () => { setPath(location.hash.slice(1) || '/dashboard'); setMenu(false); window.scrollTo(0, 0); }; window.addEventListener('hashchange', changed); return () => window.removeEventListener('hashchange', changed); }, []);
  function login(result) { setSession(result.token, () => { setUser(null); setMessage('Your session has expired. Please sign in again.'); }); setUser(result.user); setMessage(''); location.hash = '/dashboard'; }
  async function logout() { setLogoutError(''); try { await api('/auth/logout', { method: 'POST' }); setSession(null); setUser(null); location.hash = '/login'; } catch (e) { setLogoutError('Sign out failed: ' + e.message); } }
  if (!user) return <Login onLogin={login} message={message} />;
  const links = navigation(user), detail = /^\/grievances\/([a-f\d]{24})$/i.exec(path);
  let page = <div className="panel"><h1>Page unavailable</h1><p>This page does not exist or is not available for your role.</p><a href="#/dashboard">Return to overview</a></div>;
  if (path === '/dashboard' || path === '/' || path === '/login') page = <Dashboard user={user} />;
  if (path === '/grievances') page = <GrievanceList user={user} />;
  if (path === '/submit' && user.role === 'contractor') page = <SubmitGrievance user={user} />;
  if (detail) page = <GrievanceDetail key={detail[1]} id={detail[1]} user={user} />;
  if (path === '/notifications') page = <Notifications />;
  if (user.role === 'admin') { if (path === '/admin/users') page = <Users />; if (path === '/admin/routing') page = <Routing />; if (path === '/admin/holidays') page = <Holidays />; if (path === '/admin/packages') page = <Packages />; if (path === '/admin/test-clock') page = <TestClock />; if (path === '/admin/management') page = <Management />; if (path === '/admin/reports') page = <Reports />; }
  return <div className="app-shell"><a className="skip" href="#main">Skip to content</a><aside className={'sidebar ' + (menu ? 'open' : '')}><a href="#/dashboard" className="brand"><span className="brand-mark">↗</span><span>The Clear Path<small>RODIC CONSULTANTS</small></span></a><p className="nav-label">WORKSPACE</p><nav aria-label="Main navigation">{links.map(([url, label, icon]) => <a key={url} className={path === url ? 'active' : ''} aria-current={path === url ? 'page' : undefined} href={'#' + url}><span aria-hidden="true">{icon}</span>{label}</a>)}</nav><div className="sidebar-foot"><span className="secure-dot" />Secure project workspace<small>Contractor Grievance Redressal System</small></div></aside><div className="workspace"><header className="topbar"><button className="secondary menu-button" onClick={() => setMenu(!menu)} aria-expanded={menu} aria-label="Toggle navigation">☰</button><span className="muted">Grievance Management Portal</span><div className="profile"><span className="avatar">{user.name.slice(0, 1).toUpperCase()}</span><span>{user.name}<small>{roles[user.role]}</small></span><button className="secondary" onClick={logout}>Sign out</button></div></header><main id="main" className="content" key={path}><Notice error={logoutError} />{page}</main><footer>© Rodic Consultants <span>The Clear Path · All times shown in IST</span></footer></div></div>;
}
