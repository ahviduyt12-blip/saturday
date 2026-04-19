// ===== SATURDAY PLATFORM - MAIN JS =====
'use strict';

const API_BASE = '/api';


// ===== STORAGE HELPERS =====
const Storage = {
  get: (key) => { try { return JSON.parse(localStorage.getItem(key)); } catch { return null; } },
  set: (key, val) => localStorage.setItem(key, JSON.stringify(val)),
  remove: (key) => localStorage.removeItem(key),
  clear: () => localStorage.clear()
};

// ===== API HELPER =====
const API = {
  token: () => Storage.get('sat_token'),
  headers: () => ({
    'Content-Type': 'application/json',
    ...(API.token() ? { 'Authorization': `Bearer ${API.token()}` } : {})
  }),
  async req(method, path, body) {
    try {
      const res = await fetch(API_BASE + path, {
        method,
        headers: API.headers(),
        ...(body ? { body: JSON.stringify(body) } : {})
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.message || 'Request failed');
      return data;
    } catch (err) {
      throw err;
    }
  },
  get: (path) => API.req('GET', path),
  post: (path, body) => API.req('POST', path, body),
  put: (path, body) => API.req('PUT', path, body),
  delete: (path) => API.req('DELETE', path)
};

// ===== TOAST =====
const Toast = {
  container: null,
  init() {
    this.container = document.querySelector('.toast-container');
    if (!this.container) {
      this.container = document.createElement('div');
      this.container.className = 'toast-container';
      document.body.appendChild(this.container);
    }
  },
  show(msg, type = 'info', duration = 3500) {
    if (!this.container) this.init();
    const icons = { success: '✅', error: '❌', info: '💡' };
    const toast = document.createElement('div');
    toast.className = `toast ${type}`;
    toast.innerHTML = `<span>${icons[type] || '💡'}</span><span>${msg}</span>`;
    this.container.appendChild(toast);
    setTimeout(() => { toast.style.opacity = '0'; toast.style.transition = 'opacity 0.3s'; setTimeout(() => toast.remove(), 300); }, duration);
  },
  success: (msg) => Toast.show(msg, 'success'),
  error: (msg) => Toast.show(msg, 'error'),
  info: (msg) => Toast.show(msg, 'info')
};

// ===== AUTH =====
const Auth = {
  user: null,
  isLoggedIn: () => !!Storage.get('sat_token'),
  getUser: () => Storage.get('sat_user'),
  setSession: (token, user) => {
    Storage.set('sat_token', token);
    Storage.set('sat_user', user);
    Auth.user = user;
  },
  logout() {
    Storage.remove('sat_token');
    Storage.remove('sat_user');
    Auth.user = null;
    window.location.href = '/';
  },
  requireAuth() {
    if (!Auth.isLoggedIn()) {
      window.location.href = '/';
      return false;
    }
    Auth.user = Auth.getUser();
    return true;
  }
};

// ===== SIDEBAR =====
const Sidebar = {
  init() {
    const menuBtn = document.querySelector('.menu-btn');
    const overlay = document.querySelector('.sidebar-overlay');
    const sidebar = document.querySelector('.sidebar');
    const logoutBtn = document.querySelector('.logout-btn');

    if (menuBtn) menuBtn.addEventListener('click', () => Sidebar.toggle());
    if (overlay) overlay.addEventListener('click', () => Sidebar.close());
    if (logoutBtn) logoutBtn.addEventListener('click', () => {
      if (confirm('Are you sure you want to logout?')) Auth.logout();
    });

    // Populate user info
    const user = Auth.getUser();
    if (user) {
      const nameEl = sidebar?.querySelector('.user-name');
      const phoneEl = sidebar?.querySelector('.user-phone');
      if (nameEl) nameEl.textContent = user.name || 'User';
      if (phoneEl) phoneEl.textContent = user.phone || '';
      Sidebar.updateBalance();
    }
  },
  toggle() {
    const menuBtn = document.querySelector('.menu-btn');
    const overlay = document.querySelector('.sidebar-overlay');
    const sidebar = document.querySelector('.sidebar');
    menuBtn?.classList.toggle('active');
    overlay?.classList.toggle('active');
    sidebar?.classList.toggle('active');
  },
  close() {
    document.querySelector('.menu-btn')?.classList.remove('active');
    document.querySelector('.sidebar-overlay')?.classList.remove('active');
    document.querySelector('.sidebar')?.classList.remove('active');
  },
  async updateBalance() {
    try {
      const data = await API.get('/user/balance');
      const balEls = document.querySelectorAll('.user-balance, .balance-amount');
      balEls.forEach(el => el.textContent = `৳${(data.balance || 0).toFixed(2)}`);
      const badgeEl = document.querySelector('.balance-badge');
      if (badgeEl) badgeEl.innerHTML = `💰 ৳${(data.balance || 0).toFixed(2)}`;
    } catch {}
  }
};

// ===== BOTTOM NAV =====
const BottomNav = {
  pages: {
    home: '/home.html',
    tax: '/pages/tax.html',
    vip: '/pages/vip.html',
    withdraw: '/pages/withdraw.html',
    help: '/pages/help.html',
  },
  init() {
    const tabs = document.querySelectorAll('.nav-tab');
    tabs.forEach(tab => {
      tab.addEventListener('click', () => {
        const page = tab.dataset.page;
        if (page && this.pages[page]) {
          window.location.href = this.pages[page];
        }
      });
    });
    // Set active tab
    const current = window.location.pathname.split('/').pop().replace('.html','') || 'home';
    tabs.forEach(tab => {
      if (tab.dataset.page === current || (current === 'home' && tab.dataset.page === 'home')) {
        tab.classList.add('active');
      }
    });
  }
};

// ===== COPY TO CLIPBOARD =====
function copyToClipboard(text) {
  if (navigator.clipboard) {
    navigator.clipboard.writeText(text).then(() => Toast.success('Copied to clipboard!'));
  } else {
    const el = document.createElement('textarea');
    el.value = text;
    document.body.appendChild(el);
    el.select();
    document.execCommand('copy');
    el.remove();
    Toast.success('Copied!');
  }
}

// ===== FORMAT DATE =====
function formatDate(dateStr) {
  const d = new Date(dateStr);
  return d.toLocaleDateString('en-BD', { year: 'numeric', month: 'short', day: 'numeric' });
}

// ===== FORMAT AMOUNT =====
function formatAmount(val) {
  return `৳${parseFloat(val || 0).toFixed(2)}`;
}

// ===== COUNTDOWN TIMER =====
function startCountdown(seconds, el, onDone) {
  let remaining = seconds;
  el.textContent = formatTime(remaining);
  const interval = setInterval(() => {
    remaining--;
    el.textContent = formatTime(remaining);
    if (remaining <= 0) {
      clearInterval(interval);
      if (onDone) onDone();
    }
  }, 1000);
  return interval;
}

function formatTime(secs) {
  const m = Math.floor(secs / 60).toString().padStart(2, '0');
  const s = (secs % 60).toString().padStart(2, '0');
  return `${m}:${s}`;
}

// ===== INIT ON PAGE LOAD =====
document.addEventListener('DOMContentLoaded', () => {
  Toast.init();

  // Check auth for protected pages
  const publicPages = ['/', '/index.html'];
  const isPublic = publicPages.some(p => window.location.pathname === p || window.location.pathname.endsWith(p));
  if (!isPublic) {
    if (!Auth.requireAuth()) return;
    Sidebar.init();
    BottomNav.init();
  }

  // Nav items routing
  document.querySelectorAll('[data-route]').forEach(el => {
    el.addEventListener('click', () => {
      const route = el.dataset.route;
      if (route) window.location.href = route;
    });
  });
});