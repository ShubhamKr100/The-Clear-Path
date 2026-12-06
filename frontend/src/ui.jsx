import React, { useEffect, useState } from 'react';
import { api } from './api';
export const roles = { contractor: 'Contractor', level1: 'Level 1 Officer', level2: 'Level 2 Officer', level3: 'Level 3 Officer', admin: 'Administrator' };
export const date = value => value ? new Date(value).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', dateStyle: 'medium', timeStyle: 'short' }) + ' IST' : 'Not available';
export function useResource(path, revision = 0) {
  const [state, setState] = useState({ loading: true });
  useEffect(() => {
    const controller = new AbortController(); setState(previous => ({ path, loading: true, ...(previous.path === path ? { data: previous.data } : {}) }));
    api(path, { signal: controller.signal }).then(data => setState({ path, data })).catch(error => { if (error.name !== 'AbortError') setState({ path, error: error.message }); });
    return () => controller.abort();
  }, [path, revision]);
  return state;
}
export function Notice({ error, success }) { return error ? <div className="notice error" role="alert">{error}</div> : success ? <div className="notice success" role="status">{success}</div> : null; }
export function Resource({ state, children }) { return state.error ? <Notice error={state.error} /> : state.data ? children(state.data) : <div className="loading" role="status"><span className="spinner" />Loading…</div>; }
export function Panel({ title, children, aside }) { return <section className="panel"><div className="panel-head"><h2>{title}</h2>{aside}</div>{children}</section>; }
export function Empty({ children = 'No records to display.' }) { return <div className="empty"><span aria-hidden="true">◇</span><p>{children}</p></div>; }
export function Badge({ status }) { return <span className={'badge ' + (['Closed', 'Resolved'].includes(status) ? 'good' : status === 'Awaiting Contractor' || status === 'Breached' ? 'warn' : '')}>{status}</span>; }
export function Field({ label, children, ...props }) { return <label className="field"><span>{label}</span>{children || <input {...props} />}{label === 'Amount involved (₹, optional)' && <small>Variant A: amounts above ₹25 lakh route directly to Level 2 and use its 5-working-day SLA.</small>}</label>; }
export function Pager({ page, setPage, count, size = 50, hasNext }) { return <div className="pager"><button className="secondary" disabled={page <= 1} onClick={() => setPage(page - 1)}>Previous</button><span>Page {page}</span><button className="secondary" disabled={hasNext === undefined ? count < size : !hasNext} onClick={() => setPage(page + 1)}>Next</button></div>; }
export function useAction() {
  const [busy, setBusy] = useState(false), [error, setError] = useState(''), [success, setSuccess] = useState('');
  async function run(fn, message = 'Changes saved.') { if (busy) return; setBusy(true); setError(''); setSuccess(''); try { await fn(); setSuccess(message); } catch (e) { setError(e.message); } finally { setBusy(false); } }
  function clear() { setError(''); setSuccess(''); }
  return { busy, error, success, run, clear };
}
