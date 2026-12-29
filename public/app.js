'use strict';

window.App = {
  state: {
    user: null,
    agency: {
      agency_name: 'Saibaba',
      agency_subtitle: 'Astral Adhesives Wholesale Agency',
      agency_location: 'Mahabubabad',
      agency_phone: '',
      demo_mode: false,
    },
    csrfToken: null,
    route: 'landing',
    adminSection: 'dashboard',
    adminFilterShopStatus: '',
    shopSection: 'home',
    cart: {}, // productId -> { product, qty }
    pendingBadgeCount: 0,
  },

  // Strict HTML escaping for XSS protection
  esc(value) {
    if (value === null || value === undefined) return '';
    return String(value)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  },

  formatINR(paise) {
    const val = Number(paise || 0) / 100;
    const neg = val < 0;
    const formatted = Math.abs(val).toLocaleString('en-IN', {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    });
    return `${neg ? '-' : ''}₹${formatted}`;
  },

  formatDate(iso) {
    if (!iso) return '—';
    const d = new Date(iso.length === 10 ? `${iso}T00:00:00+05:30` : iso);
    if (Number.isNaN(d.getTime())) return iso;
    return d.toLocaleDateString('en-IN', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      timeZone: 'Asia/Kolkata',
    });
  },

  formatDateTime(iso) {
    if (!iso) return '—';
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return iso;
    return d.toLocaleString('en-IN', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      timeZone: 'Asia/Kolkata',
    });
  },

  todayIso() {
    const now = new Date();
    const ist = new Date(now.getTime() + 5.5 * 60 * 60 * 1000);
    return ist.toISOString().slice(0, 10);
  },

  statusBadge(status) {
    const labels = {
      pending: 'Pending',
      confirmed: 'Confirmed',
      dispatched: 'Dispatched',
      delivered: 'Delivered',
      cancelled: 'Cancelled',
      active: 'Active',
      inactive: 'Inactive',
      rejected: 'Rejected',
    };
    const label = labels[status] || status;
    return `<span class="badge badge-${this.esc(status)}">${this.esc(label)}</span>`;
  },

  modeLabel(mode) {
    const map = {
      cash: 'Cash',
      upi: 'UPI',
      bank_transfer: 'Bank Transfer',
      cheque: 'Cheque',
      other: 'Other',
    };
    return map[mode] || mode;
  },

  demoBanner() {
    if (!this.state.agency?.demo_mode) return '';
    return `<div class="demo-banner no-print">${Icons.alert.replace('svg ', 'svg width="15" height="15" ')} DEMO DATA ACTIVE — Sample shops, products, orders, and payments are labeled DEMO for evaluation.</div>`;
  },

  async api(path, options = {}) {
    const method = (options.method || 'GET').toUpperCase();
    const headers = { ...(options.headers || {}) };
    if (options.body !== undefined) {
      headers['Content-Type'] = 'application/json';
    }
    if (method !== 'GET' && method !== 'HEAD' && this.state.csrfToken) {
      headers['X-CSRF-Token'] = this.state.csrfToken;
    }
    const res = await fetch(path, {
      method,
      headers,
      credentials: 'same-origin',
      body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
    });
    let data = {};
    const ct = res.headers.get('content-type') || '';
    if (ct.includes('application/json')) {
      data = await res.json();
    }
    if (!res.ok) {
      const err = new Error(data.error || `Request failed (${res.status})`);
      err.status = res.status;
      err.code = data.code;
      if (res.status === 401 && path !== '/api/auth/login' && path !== '/api/auth/me') {
        this.state.user = null;
        this.state.csrfToken = null;
        this.navigate('login');
      }
      throw err;
    }
    return data;
  },

  toast(message, type = 'success') {
    const container = document.getElementById('toast-container');
    if (!container) return;
    const el = document.createElement('div');
    el.className = `toast toast-${type}`;
    const icon = type === 'error' ? Icons.alert : Icons.check;
    el.innerHTML = `${icon}<span>${this.esc(message)}</span>`;
    container.appendChild(el);
    setTimeout(() => {
      el.style.opacity = '0';
      el.style.transition = 'opacity 0.25s ease';
      setTimeout(() => el.remove(), 260);
    }, 3800);
  },

  openModal({ title, bodyHtml, footerHtml = '', large = false, onOpen = null }) {
    const root = document.getElementById('modal-root');
    root.innerHTML = `
      <div class="modal-panel ${large ? 'modal-lg' : ''}">
        <div class="modal-header">
          <h3>${this.esc(title)}</h3>
          <button type="button" class="btn btn-ghost btn-icon" data-modal-close aria-label="Close">
            ${Icons.close}
          </button>
        </div>
        <div class="modal-body">${bodyHtml}</div>
        ${footerHtml ? `<div class="modal-footer">${footerHtml}</div>` : ''}
      </div>
    `;
    root.classList.remove('hidden');
    root.querySelectorAll('[data-modal-close]').forEach((btn) => {
      btn.addEventListener('click', () => this.closeModal());
    });
    root.onclick = (e) => {
      if (e.target === root) this.closeModal();
    };
    if (onOpen) onOpen(root);
    return root;
  },

  closeModal() {
    const root = document.getElementById('modal-root');
    if (!root) return;
    root.classList.add('hidden');
    root.innerHTML = '';
    root.onclick = null;
  },

  confirmAction({ title, message, confirmLabel = 'Confirm', confirmClass = 'btn-danger', onConfirm }) {
    this.openModal({
      title,
      bodyHtml: `<p style="color:var(--slate-700);line-height:1.6;">${this.esc(message)}</p>`,
      footerHtml: `
        <button type="button" class="btn btn-outline" data-modal-close>Cancel</button>
        <button type="button" class="btn ${this.esc(confirmClass)}" id="confirm-modal-btn">${this.esc(confirmLabel)}</button>
      `,
      onOpen: (root) => {
        const btn = root.querySelector('#confirm-modal-btn');
        btn.addEventListener('click', async () => {
          btn.disabled = true;
          try {
            await onConfirm();
            this.closeModal();
          } catch (err) {
            this.toast(err.message, 'error');
            btn.disabled = false;
          }
        });
      },
    });
  },

  navigate(route, opts = {}) {
    this.state.route = route;
    if (opts.adminSection) this.state.adminSection = opts.adminSection;
    if (opts.adminFilterShopStatus !== undefined) this.state.adminFilterShopStatus = opts.adminFilterShopStatus;
    if (opts.shopSection) this.state.shopSection = opts.shopSection;
    this.render();
    window.scrollTo({ top: 0, behavior: 'auto' });
  },

  async logout() {
    try {
      await this.api('/api/auth/logout', { method: 'POST' });
    } catch {
      // Ignore error on logout
    }
    this.state.user = null;
    this.state.csrfToken = null;
    this.state.cart = {};
    this.toast('Logged out safely.');
    this.navigate('landing');
  },

  renderInvoiceHtml(order, items, payments, agency) {
    const e = (v) => this.esc(v);
    const itemsRows = items.map((it, idx) => `
      <tr>
        <td>${idx + 1}</td>
        <td>
          <div class="fw-600">${e(it.product_name_snapshot)}</div>
          <div class="text-muted" style="font-size:12px;">${e(it.sku_snapshot)}${it.hsn_snapshot ? ` · HSN ${e(it.hsn_snapshot)}` : ''} · ${e(it.unit_snapshot)}</div>
        </td>
        <td class="text-right">${it.quantity}</td>
        <td class="text-right">${this.formatINR(it.unit_price_paise)}</td>
        <td class="text-right">${it.gst_percent_snapshot}%</td>
        <td class="text-right fw-600">${this.formatINR(it.line_total_paise)}</td>
      </tr>
    `).join('');

    const payRows = (payments || []).filter((p) => !p.is_voided).map((p) => `
      <div style="display:flex;justify-content:space-between;font-size:13px;padding:4px 0;">
        <span>${e(p.receipt_number)} (${this.formatDate(p.payment_date)} · ${e(this.modeLabel(p.payment_mode))})</span>
        <span class="fw-600 text-success">${this.formatINR(p.amount_paise)}</span>
      </div>
    `).join('');

    return `
      <div class="invoice-doc">
        <div style="display:flex;flex-wrap:wrap;justify-content:space-between;gap:14px;border-bottom:2px solid var(--navy-900);padding-bottom:14px;margin-bottom:16px;">
          <div>
            <div style="font-size:22px;font-weight:800;color:var(--navy-950);">${e(agency?.agency_name || 'Saibaba')}</div>
            <div style="font-size:13.5px;color:var(--blue-700);font-weight:600;">${e(agency?.agency_subtitle || 'Astral Adhesives Wholesale Agency')}</div>
            <div style="font-size:13px;color:var(--slate-600);">${e(agency?.agency_location || 'Mahabubabad')}${agency?.agency_phone ? ` · Ph: ${e(agency.agency_phone)}` : ''}${agency?.agency_gst ? ` · GST: ${e(agency.agency_gst)}` : ''}</div>
          </div>
          <div style="text-align:right;">
            <div style="font-size:12px;text-transform:uppercase;color:var(--slate-500);font-weight:700;">Wholesale Order</div>
            <div class="font-mono fw-800" style="font-size:17px;">${e(order.order_number)}</div>
            <div style="font-size:13px;color:var(--slate-600);">${this.formatDateTime(order.created_at)}</div>
            <div style="margin-top:4px;">${this.statusBadge(order.status)} ${order.is_demo ? '<span class="badge badge-demo">DEMO</span>' : ''}</div>
          </div>
        </div>

        <div style="background:var(--slate-50);border:1px solid var(--slate-200);border-radius:10px;padding:12px 14px;margin-bottom:16px;font-size:13.5px;">
          <div style="font-size:11.5px;font-weight:700;text-transform:uppercase;color:var(--slate-500);margin-bottom:2px;">Bill To</div>
          <div class="fw-700">${e(order.shop_name)} <span class="text-muted font-mono">(${e(order.shop_code)})</span></div>
          <div>${e(order.owner_name)} · ${e(order.mobile)}</div>
          <div>${e(order.address)}, ${e(order.area)}, ${e(order.city || 'Mahabubabad')}</div>
          ${order.gst_number ? `<div>GSTIN: <span class="font-mono">${e(order.gst_number)}</span></div>` : ''}
        </div>

        <div class="table-wrap" style="border:1px solid var(--slate-200);border-radius:10px;margin-bottom:14px;">
          <table class="data-table">
            <thead>
              <tr>
                <th>#</th>
                <th>Product</th>
                <th class="text-right">Qty</th>
                <th class="text-right">Rate</th>
                <th class="text-right">GST</th>
                <th class="text-right">Total</th>
              </tr>
            </thead>
            <tbody>${itemsRows}</tbody>
          </table>
        </div>

        <div style="max-width:300px;margin-left:auto;font-size:14px;">
          <div style="display:flex;justify-content:space-between;padding:4px 0;"><span class="text-muted">Subtotal</span><span>${this.formatINR(order.subtotal_paise)}</span></div>
          <div style="display:flex;justify-content:space-between;padding:4px 0;"><span class="text-muted">GST</span><span>${this.formatINR(order.gst_paise)}</span></div>
          ${order.discount_paise > 0 ? `<div style="display:flex;justify-content:space-between;padding:4px 0;"><span class="text-muted">Discount</span><span class="text-success">-${this.formatINR(order.discount_paise)}</span></div>` : ''}
          <div style="display:flex;justify-content:space-between;padding:8px 0 4px;border-top:2px solid var(--slate-200);font-size:16px;font-weight:800;color:var(--navy-950);">
            <span>Grand Total</span><span>${this.formatINR(order.total_paise)}</span>
          </div>
        </div>

        ${order.customer_notes ? `<div class="alert alert-info" style="margin-top:14px;margin-bottom:0;"><strong>Shop Note:</strong>&nbsp;${e(order.customer_notes)}</div>` : ''}
        ${order.admin_notes ? `<div class="alert alert-warning" style="margin-top:10px;margin-bottom:0;"><strong>Agency Note:</strong>&nbsp;${e(order.admin_notes)}</div>` : ''}
        ${payRows ? `<div style="margin-top:14px;padding-top:12px;border-top:1px dashed var(--slate-300);"><div style="font-size:12px;font-weight:700;text-transform:uppercase;color:var(--slate-500);margin-bottom:4px;">Linked Payments</div>${payRows}</div>` : ''}
      </div>
    `;
  },

  render() {
    const root = document.getElementById('app');
    const user = this.state.user;

    if (this.state.route === 'landing') {
      Views.renderLanding(root);
      return;
    }
    if (this.state.route === 'login') {
      Views.renderLogin(root);
      return;
    }
    if (this.state.route === 'register') {
      Views.renderRegister(root);
      return;
    }
    if (this.state.route === 'register-success') {
      Views.renderRegisterSuccess(root);
      return;
    }

    if (!user) {
      Views.renderLanding(root);
      return;
    }

    if (user.role === 'admin') {
      Views.renderAdminShell(root);
      return;
    }

    if (user.role === 'shop') {
      if (user.shop?.status !== 'active') {
        Views.renderShopStatusGate(root);
        return;
      }
      Views.renderShopShell(root);
      return;
    }

    Views.renderLanding(root);
  },

  async init() {
    try {
      const data = await this.api('/api/auth/me');
      if (data.agency) this.state.agency = data.agency;
      if (data.authenticated && data.user) {
        this.state.user = data.user;
        this.state.csrfToken = data.user.csrf_token;
        if (data.user.role === 'admin') {
          this.state.route = 'admin';
        } else {
          this.state.route = 'shop';
        }
      } else {
        this.state.route = 'landing';
      }
    } catch {
      this.state.route = 'landing';
    }
    this.render();
  },
};

window.Views = {};
document.addEventListener('DOMContentLoaded', () => {
  App.init();
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('/sw.js').catch(() => {});
  }
});
