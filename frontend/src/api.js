let token = null;
let expired = () => {};
export function setSession(value, onExpired = () => {}) { token = value; expired = onExpired; }
export async function api(path, { method = 'GET', body, blob = false, signal } = {}) {
  let response;
  try {
    response = await fetch('/api' + path, { method, signal, headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}) }, ...(body !== undefined ? { body: JSON.stringify(body) } : {}) });
  } catch (error) {
    if (error.name === 'AbortError') throw error;
    throw new Error('Unable to reach the service. Check your connection and try again.');
  }
  if (!response.ok) {
    const data = await response.json().catch(() => ({}));
    if (response.status === 401 && path !== '/auth/login') { token = null; expired(); }
    const fallback = response.status === 404 ? 'This record is unavailable or you do not have access.' : 'The request could not be completed.';
    throw new Error(data.message || fallback);
  }
  if (response.status === 204) return null;
  if (blob) return response.blob();
  return response.json();
}
export async function upload(id, file, internal = false) {
  if (!file || !file.size || file.size > 1024 * 1024 || !['application/pdf', 'image/png', 'image/jpeg'].includes(file.type)) throw new Error('Choose a PDF, PNG or JPEG file, no larger than 1 MiB.');
  const base64 = await new Promise((resolve, reject) => { const reader = new FileReader(); reader.onload = () => resolve(reader.result.split(',')[1]); reader.onerror = () => reject(new Error('Could not read the file.')); reader.readAsDataURL(file); });
  return api(`/grievances/${id}/attachments`, { method: 'POST', body: { name: file.name, mime: file.type, base64, internal } });
}
export async function download(id, attachment) {
  const data = await api(`/grievances/${id}/attachments/${attachment._id}`, { blob: true });
  const url = URL.createObjectURL(data), link = document.createElement('a');
  link.href = url; link.download = attachment.name; link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
export async function downloadFile(path, filename) {
  const data = await api(path, { blob: true });
  const url = URL.createObjectURL(data), link = document.createElement('a');
  link.href = url; link.download = filename; link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
