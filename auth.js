(() => {
  const KEYS = ['profile', 'saved', 'alerts', 'roadmap'];
  let client = null;
  let user = null;
  let busy = false;

  const scopedKey = key => `careerscope:${user ? user.id : 'local'}:${key}`;
  const readLocal = (key, fallback) => {
    try { const value = localStorage.getItem(scopedKey(key)); return value === null ? fallback : JSON.parse(value); }
    catch { return fallback; }
  };
  const notify = message => window.notify ? window.notify(message) : alert(message);

  function mountAuthUI() {
    const style = document.createElement('style');
    style.textContent = '.cs-auth-btn{border:0;border-radius:8px;background:#4169e1;color:#fff;padding:9px 13px;font-weight:700;font-size:12px}.cs-auth-backdrop{position:fixed;inset:0;background:#10182799;z-index:30;display:none;place-items:center;padding:16px}.cs-auth-backdrop.open{display:grid}.cs-auth-card{width:min(420px,100%);background:var(--surface,#fff);color:var(--ink,#182230);border-radius:16px;padding:22px;box-shadow:0 20px 60px #0003}.cs-auth-card h2{margin:0 0 7px}.cs-auth-card p{color:var(--muted,#788596);font-size:12px;line-height:1.6;margin:0 0 16px}.cs-auth-card label{display:block;font-size:12px;margin:12px 0 5px}.cs-auth-card input{width:100%;padding:11px;border:1px solid var(--line,#e9edf3);border-radius:8px;background:var(--surface,#fff);color:var(--ink,#182230)}.cs-auth-actions{display:flex;gap:8px;margin-top:16px}.cs-auth-actions button{flex:1;border:0;border-radius:8px;padding:10px;font-weight:700;background:#4169e1;color:#fff}.cs-auth-actions .secondary{background:#edf1f8;color:#27364b}.cs-auth-status{min-height:18px;margin-top:12px!important}.cs-auth-resend{border:0;background:transparent;color:#4169e1;padding:0;font-size:12px;font-weight:700;cursor:pointer}.cs-account{max-width:220px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:var(--muted,#788596);font-size:11px}';
    document.head.append(style);
    const button = document.createElement('button');
    button.id = 'csAuthButton'; button.className = 'cs-auth-btn'; button.textContent = 'Sign in';
    button.onclick = () => user ? signOut() : openModal();
    const actions = document.querySelector('.top-actions');
    if (actions) actions.prepend(button);
    const modal = document.createElement('div');
    modal.id = 'csAuthBackdrop'; modal.className = 'cs-auth-backdrop';
    modal.innerHTML = '<section class="cs-auth-card" role="dialog" aria-modal="true" aria-labelledby="csAuthTitle"><h2 id="csAuthTitle">Your CareerScope account</h2><p>Sign in or create an account. Profile, saved jobs, alerts and roadmap sync privately to your account.</p><label for="csAuthEmail">Email</label><input id="csAuthEmail" type="email" autocomplete="email" required placeholder="you@example.com"><label for="csAuthPassword">Password</label><input id="csAuthPassword" type="password" autocomplete="current-password" minlength="8" required placeholder="At least 8 characters"><div class="cs-auth-actions"><button id="csSignIn">Sign in</button><button id="csSignUp" class="secondary">Create account</button></div><button id="csAuthResend" class="cs-auth-resend" type="button" style="display:none">Resend confirmation email</button><p id="csAuthStatus" class="cs-auth-status" aria-live="polite"></p><button class="cs-auth-btn" style="background:transparent;color:var(--muted,#788596);padding:5px 0" onclick="document.getElementById(\'csAuthBackdrop\').classList.remove(\'open\')">Cancel</button></section>';
    modal.addEventListener('click', event => { if (event.target === modal) modal.classList.remove('open'); });
    document.body.append(modal);
    document.getElementById('csSignIn').onclick = () => authenticate('signin');
    document.getElementById('csSignUp').onclick = () => authenticate('signup');
    document.getElementById('csAuthResend').onclick = resendConfirmation;
  }

  function openModal() {
    const backdrop = document.getElementById('csAuthBackdrop');
    backdrop.classList.add('open');
    document.getElementById('csAuthStatus').textContent = client ? '' : 'Account sync is not connected yet. Site owner must configure Supabase first.';
  }

  async function setUser(nextUser) {
    const oldUser = user;
    user = nextUser || null;
    const button = document.getElementById('csAuthButton');
    if (button) button.textContent = user ? 'Sign out' : 'Sign in';
    if (user) {
      await hydrateUserData(oldUser);
      const email = user.email || 'Signed in';
      const mini = document.querySelector('.user-mini b');
      if (mini) mini.textContent = email;
      if (window.renderJobs) window.renderJobs();
      if (window.syncSaveButtons) window.syncSaveButtons();
      if (window.restoreProfile) window.restoreProfile();
      if (window.renderForecast) window.renderForecast();
    } else if (oldUser) {
      if (window.renderJobs) window.renderJobs();
      if (window.restoreProfile) window.restoreProfile();
    }
  }

  async function hydrateUserData(previousUser) {
    const { data, error } = await client.from('user_data').select('data_key,data').eq('user_id', user.id);
    if (error) { notify(`Could not load account data: ${error.message}`); return; }
    const remote = new Map((data || []).map(row => [row.data_key, row.data]));
    for (const key of KEYS) {
      if (remote.has(key)) {
        localStorage.setItem(scopedKey(key), JSON.stringify(remote.get(key)));
      } else {
        const guestKey = `careerscope:${previousUser ? previousUser.id : 'local'}:${key}`;
        const guestValue = localStorage.getItem(guestKey);
        if (guestValue !== null) {
          try { await saveData(key, JSON.parse(guestValue)); } catch { /* invalid local data is ignored */ }
        }
      }
    }
  }

  async function saveData(key, value) {
    try { localStorage.setItem(scopedKey(key), JSON.stringify(value)); }
    catch { notify('Browser storage is unavailable.'); }
    if (!client || !user) return false;
    const { error } = await client.from('user_data').upsert({ user_id: user.id, data_key: key, data: value, updated_at: new Date().toISOString() }, { onConflict: 'user_id,data_key' });
    if (error) { notify(`Data did not sync: ${error.message}`); return false; }
    return true;
  }

  async function authenticate(mode) {
    if (!client) { openModal(); return; }
    if (busy) return;
    const email = document.getElementById('csAuthEmail').value.trim();
    const password = document.getElementById('csAuthPassword').value;
    const status = document.getElementById('csAuthStatus');
    if (!email || password.length < 8) { status.textContent = 'Enter a valid email and password with at least 8 characters.'; return; }
    busy = true; status.textContent = 'Please wait…';
    try {
      const result = mode === 'signup' ? await client.auth.signUp({ email, password, options: { emailRedirectTo: location.origin + location.pathname } }) : await client.auth.signInWithPassword({ email, password });
      if (result.error) throw result.error;
      if (mode === 'signup' && !result.data.session) { status.textContent = 'Account created. Confirm the email before signing in. Check inbox and spam, or resend the confirmation email.'; document.getElementById('csAuthResend').style.display = 'inline-block'; }
      else { status.textContent = 'Signed in. Loading your saved data…'; document.getElementById('csAuthBackdrop').classList.remove('open'); }
    } catch (error) { const message = String(error.message || 'Could not sign in.'); const lower = message.toLowerCase(); if (lower.includes('email not confirmed')) { status.textContent = 'This account is not confirmed yet. Check your inbox or resend the confirmation email.'; document.getElementById('csAuthResend').style.display = 'inline-block'; } else if (lower.includes('email address not authorized') || lower.includes('not authorized')) { status.textContent = 'Supabase email delivery is restricted. The site owner must configure a custom SMTP provider for public signups.'; } else if (lower.includes('redirect') || lower.includes('allow list')) { status.textContent = 'The site owner must add this website URL in Supabase Auth → URL Configuration.'; } else { status.textContent = message; } }
    finally { busy = false; }
  }

  async function resendConfirmation() {
    if (!client) return;
    const email = document.getElementById('csAuthEmail').value.trim();
    const status = document.getElementById('csAuthStatus');
    if (!email) { status.textContent = 'Enter your email first.'; return; }
    const button = document.getElementById('csAuthResend');
    button.disabled = true; status.textContent = 'Sending confirmation email…';
    try {
      const { error } = await client.auth.resend({ type: 'signup', email, options: { emailRedirectTo: location.origin + location.pathname } });
      if (error) throw error;
      status.textContent = 'If the address can receive mail, a confirmation email was sent. Check inbox and spam.';
    } catch (error) {
      const message = String(error.message || 'Could not resend email.');
      status.textContent = /not authorized|smtp/i.test(message) ? 'Email delivery is restricted. The site owner must configure custom SMTP for public signups.' : message;
    } finally { button.disabled = false; }
  }
  async function signOut() {
    if (!client || !user) return;
    const { error } = await client.auth.signOut();
    if (error) notify(`Sign out failed: ${error.message}`);
    else { await setUser(null); notify('Signed out. This browser’s guest data stays on this device.'); }
  }

  window.loadSavedTitles = () => readLocal('saved', []);
  window.saveCareerScopeData = (key, value) => saveData(key, value).then(ok => { if (key === "saved") notify(ok ? "Saved jobs synced to your account." : "Saved jobs are on this device; sign in to sync across devices."); return ok; });
  window.createAlert = () => {
    const alerts = readLocal('alerts', []);
    alerts.unshift({ query: document.getElementById('jobSearch').value.trim(), location: document.getElementById('locationFilter').value, createdAt: new Date().toISOString() });
    saveData('alerts', alerts.slice(0, 20)).then(ok => notify(ok ? 'Search alert saved to your account.' : 'Search alert saved on this device. Sign in to sync it across devices.'));
  };
  window.restoreProfile = () => {
    const values = readLocal('profile', null);
    if (!Array.isArray(values)) return;
    document.querySelectorAll('.profile-detail input:not([type=file]),.profile-detail select').forEach((el, i) => { if (values[i] !== undefined) el.value = values[i]; });
    const name = document.getElementById('fullName').value.trim();
    if (name && !user) document.querySelector('.user-mini b').textContent = name;
  };
  window.saveProfile = () => {
    const values = [...document.querySelectorAll('.profile-detail input:not([type=file]),.profile-detail select')].map(el => el.value);
    saveData('profile', values).then(ok => {
      const name = document.getElementById('fullName').value.trim() || 'Your profile';
      if (!user) document.querySelector('.user-mini b').textContent = name;
      if (window.renderForecast) window.renderForecast();
      notify(ok ? 'Profile saved and synced to your account.' : 'Profile saved on this device. Sign in to sync it across devices.');
    });
  };
  window.saveRoadmap = () => {
    const value = { role: document.getElementById('forecastRoleSelect')?.value || '', skills: [...document.querySelectorAll('#forecastSkills h4')].map(el => el.textContent), savedAt: new Date().toISOString() };
    saveData('roadmap', value).then(ok => notify(ok ? 'Skill list saved to your account.' : 'Skill list saved on this device. Sign in to sync it.'));
  };
  document.addEventListener('DOMContentLoaded', async () => {
    for (const key of KEYS) { const legacy = localStorage.getItem('careerscope:' + key); const guest = 'careerscope:local:' + key; if (localStorage.getItem(guest) === null && legacy !== null) localStorage.setItem(guest, legacy); }
    mountAuthUI();
    window.restoreProfile();
    const config = window.CAREERSCOPE_SUPABASE || {};
    if (!config.url || !config.anonKey || !window.supabase?.createClient) return;
    client = window.supabase.createClient(config.url, config.anonKey);
    const { data: { session } } = await client.auth.getSession();
    await setUser(session?.user || null);
    client.auth.onAuthStateChange((_event, nextSession) => { setTimeout(() => setUser(nextSession?.user || null), 0); });
  });
})();

