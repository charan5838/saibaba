'use strict';

Views.renderAdminShell = function renderAdminShell(root) {
  const user = App.state.user;
  const section = App.state.adminSection || 'dashboard';
  const e = (v) => App.esc(v);

  const navItems = [
    { id: 'dashboard', label: 'Dashboard', icon: Icons.dashboard },
    { id: 'shops', label: 'Retail Shops', icon: Icons.store, badge: App.state.pendingBadgeCount || 0 },
    { id: 'products', label: 'Products & Stock', icon: Icons.box },
    { id: 'orders', label: 'Orders', icon: Icons.orders },
    { id: 'payments', label: 'Payments', icon: Icons.wallet },
    { id: 'reports', label: 'Reports', icon: Icons.chart },
    { id: 'audit', label: 'Audit Log', icon: Icons.history },
    { id: 'settings', label: 'Settings', icon: Icons.settings },
  ];

  const titles = {
    dashboard: 'Admin Dashboard',
    shops: 'Retail Shops Directory',
    products: 'Products & Stock Management',
    orders: 'Order Management',
    payments: 'Payments & Outstanding',
    reports: 'Business Reports',
    audit: 'Admin Action Audit Log',
    settings: 'Agency Settings & Security',
  };

  root.innerHTML = `
    <div class="shell">
      <aside class="sidebar" id="admin-sidebar">
        <div class="sidebar-brand">
          ${Icons.brand}
          <div>
            <div class="sidebar-brand-title">${e(App.state.agency?.agency_name || 'Saibaba')}</div>
            <div class="sidebar-brand-sub">Owner Admin Console</div>
          </div>
        </div>
        <nav class="sidebar-nav">
          ${navItems.map((item) => `
            <button type="button" class="nav-item ${section === item.id ? 'active' : ''}" data-admin-nav="${item.id}">
              ${item.icon}<span>${e(item.label)}</span>
              ${item.badge > 0 ? `<span class="nav-badge">${item.badge}</span>` : ''}
            </button>
          `).join('')}
        </nav>
        <div class="sidebar-footer">
          <div class="sidebar-user">
            <div class="sidebar-user-name">${e(user.display_name)}</div>
            <div class="sidebar-user-role">Wholesale Owner &middot; Admin</div>
          </div>
          <button type="button" class="nav-item" id="admin-logout-btn">
            ${Icons.logout}<span>Logout</span>
          </button>
        </div>
      </aside>
      <div class="sidebar-backdrop hidden" id="admin-backdrop"></div>

      <div class="main-area">
        ${App.demoBanner()}
        <header class="topbar">
          <div class="topbar-left">
            <button type="button" class="btn btn-ghost btn-icon mobile-menu-btn" id="admin-menu-btn" aria-label="Open menu">
              ${Icons.menu}
            </button>
            <h1 class="topbar-title">${e(titles[section] || 'Admin')}</h1>
          </div>
          <div class="topbar-right">
            <button type="button" class="btn btn-sm btn-primary hide-xs" id="topbar-add-payment">
              ${Icons.plus}<span>Record Payment</span>
            </button>
          </div>
        </header>

        <main class="page-content" id="admin-content">
          <div class="boot-screen" style="min-height:240px;"><div class="boot-spinner"></div><p>Loading…</p></div>
        </main>
      </div>
    </div>
  `;

  const sidebar = root.querySelector('#admin-sidebar');
  const backdrop = root.querySelector('#admin-backdrop');
  const closeMenu = () => {
    sidebar.classList.remove('open');
    backdrop.classList.add('hidden');
  };

  root.querySelector('#admin-menu-btn').addEventListener('click', () => {
    sidebar.classList.add('open');
    backdrop.classList.remove('hidden');
  });
  backdrop.addEventListener('click', closeMenu);
  root.querySelector('#admin-logout-btn').addEventListener('click', () => App.logout());
  root.querySelector('#topbar-add-payment').addEventListener('click', () => openRecordPaymentModal(null, () => App.render()));

  root.querySelectorAll('[data-admin-nav]').forEach((btn) => {
    btn.addEventListener('click', () => {
      closeMenu();
      App.state.adminSection = btn.dataset.adminNav;
      if (btn.dataset.adminNav !== 'shops') App.state.adminFilterShopStatus = '';
      App.render();
    });
  });

  const content = root.querySelector('#admin-content');
  if (section === 'dashboard') loadAdminDashboard(content);
  else if (section === 'shops') loadAdminShops(content);
  else if (section === 'products') loadAdminProducts(content);
  else if (section === 'orders') loadAdminOrders(content);
  else if (section === 'payments') loadAdminPayments(content);
  else if (section === 'reports') loadAdminReports(content);
  else if (section === 'audit') loadAdminAudit(content);
  else if (section === 'settings') loadAdminSettings(content);
};

// -------------------- 1. DASHBOARD --------------------
async function loadAdminDashboard(container) {
  try {
    const d = await App.api('/api/admin/dashboard');
    App.state.pendingBadgeCount = d.shops.pending || 0;
    const e = (v) => App.esc(v);

    // Refresh nav badge without full re-render
    const shopsNav = document.querySelector('[data-admin-nav="shops"]');
    if (shopsNav) {
      const oldBadge = shopsNav.querySelector('.nav-badge');
      if (oldBadge) oldBadge.remove();
      if (d.shops.pending > 0) {
        const b = document.createElement('span');
        b.className = 'nav-badge';
        b.textContent = String(d.shops.pending);
        shopsNav.appendChild(b);
      }
    }

    container.innerHTML = `
      <div class="page-header">
        <div>
          <h2>Business Overview</h2>
          <p>Saibaba &middot; Astral Adhesives Wholesale Agency, Mahabubabad</p>
        </div>
        <div class="actions-row">
          <button type="button" class="btn btn-outline" id="dash-go-reports">${Icons.chart}<span>View Reports</span></button>
          <button type="button" class="btn btn-primary" id="dash-record-pay">${Icons.plus}<span>Record Payment</span></button>
        </div>
      </div>

      <div class="stats-grid">
        <div class="stat-card clickable" data-dash-shops="">
          <div class="stat-top">
            <span class="stat-label">Total Shops</span>
            <div class="stat-icon" style="background:var(--blue-100);color:var(--blue-700);">${Icons.store}</div>
          </div>
          <div class="stat-value">${d.shops.total}</div>
          <div class="stat-meta">Registered retail dealers</div>
        </div>

        <div class="stat-card clickable" data-dash-shops="pending">
          <div class="stat-top">
            <span class="stat-label">Pending Approval</span>
            <div class="stat-icon" style="background:var(--amber-100);color:var(--amber-600);">${Icons.clock}</div>
          </div>
          <div class="stat-value ${d.shops.pending > 0 ? 'text-amber' : ''}">${d.shops.pending}</div>
          <div class="stat-meta">Awaiting your approval</div>
        </div>

        <div class="stat-card clickable" data-dash-shops="active">
          <div class="stat-top">
            <span class="stat-label">Active Shops</span>
            <div class="stat-icon" style="background:var(--green-100);color:var(--green-700);">${Icons.check}</div>
          </div>
          <div class="stat-value text-success">${d.shops.active}</div>
          <div class="stat-meta">Can browse &amp; order</div>
        </div>

        <div class="stat-card clickable" data-dash-shops="inactive">
          <div class="stat-top">
            <span class="stat-label">Inactive Shops</span>
            <div class="stat-icon" style="background:var(--slate-200);color:var(--slate-600);">${Icons.alert}</div>
          </div>
          <div class="stat-value">${d.shops.inactive}</div>
          <div class="stat-meta">${d.shops.rejected > 0 ? `${d.shops.rejected} rejected` : 'Paused accounts'}</div>
        </div>
      </div>

      <div class="stats-grid">
        <div class="stat-card">
          <span class="stat-label">Total Outstanding Balance</span>
          <div class="stat-value text-danger">${App.formatINR(d.financials.total_outstanding_paise)}</div>
          <div class="stat-meta">Receivable across all shops</div>
        </div>
        <div class="stat-card">
          <span class="stat-label">Today's Orders</span>
          <div class="stat-value">${App.formatINR(d.today.sales_today_paise)}</div>
          <div class="stat-meta">${d.today.orders_today} order(s) placed today</div>
        </div>
        <div class="stat-card">
          <span class="stat-label">Today's Collections</span>
          <div class="stat-value text-success">${App.formatINR(d.today.collected_today_paise)}</div>
          <div class="stat-meta">Payments received today</div>
        </div>
        <div class="stat-card clickable" id="dash-low-stock-card">
          <span class="stat-label">Pending Orders / Low Stock</span>
          <div class="stat-value">${d.orders.pending} <span style="font-size:15px;color:var(--slate-400);font-weight:600;">/</span> <span class="${d.products.low_stock > 0 ? 'text-amber' : ''}">${d.products.low_stock}</span></div>
          <div class="stat-meta">${d.orders.confirmed} confirmed &middot; ${d.orders.dispatched} dispatched</div>
        </div>
      </div>

      ${d.pending_shops.length > 0 ? `
        <div class="card">
          <div class="card-header">
            <h3>Pending Shop Registrations (${d.shops.pending})</h3>
            <button type="button" class="btn btn-sm btn-ghost" data-dash-shops="pending">View all</button>
          </div>
          <div class="table-wrap">
            <table class="data-table">
              <thead><tr><th>Shop</th><th>Owner &amp; Mobile</th><th>Area</th><th>Registered</th><th class="text-right">Action</th></tr></thead>
              <tbody>
                ${d.pending_shops.map((s) => `
                  <tr>
                    <td><div class="fw-700">${e(s.shop_name)}</div><div class="font-mono text-muted" style="font-size:12px;">${e(s.shop_code)}</div></td>
                    <td><div>${e(s.owner_name)}</div><div class="text-muted" style="font-size:12.5px;">${e(s.mobile)}</div></td>
                    <td>${e(s.area)}</td>
                    <td class="nowrap text-muted">${App.formatDate(s.created_at)}</td>
                    <td class="text-right nowrap">
                      <button type="button" class="btn btn-sm btn-success" data-quick-approve="${s.id}" data-name="${e(s.shop_name)}">Approve</button>
                      <button type="button" class="btn btn-sm btn-outline" data-quick-reject="${s.id}" data-name="${e(s.shop_name)}">Reject</button>
                    </td>
                  </tr>
                `).join('')}
              </tbody>
            </table>
          </div>
        </div>
      ` : ''}

      <div class="two-col-grid">
        <div class="card">
          <div class="card-header">
            <h3>Recent Orders</h3>
            <button type="button" class="btn btn-sm btn-ghost" id="dash-all-orders">View all</button>
          </div>
          ${d.recent_orders.length === 0 ? `<div class="empty-state">${Icons.orders}<p>No orders yet.</p></div>` : `
            <div class="table-wrap">
              <table class="data-table">
                <thead><tr><th>Order</th><th>Shop</th><th>Status</th><th class="text-right">Amount</th></tr></thead>
                <tbody>
                  ${d.recent_orders.map((o) => `
                    <tr data-dash-order="${o.id}" style="cursor:pointer;">
                      <td class="font-mono fw-600">${e(o.order_number)}</td>
                      <td><div class="fw-600">${e(o.shop_name)}</div><div class="text-muted" style="font-size:12px;">${e(o.area)}</div></td>
                      <td>${App.statusBadge(o.status)}</td>
                      <td class="text-right fw-700 nowrap">${App.formatINR(o.total_paise)}</td>
                    </tr>
                  `).join('')}
                </tbody>
              </table>
            </div>
          `}
        </div>

        <div class="card">
          <div class="card-header">
            <h3>Top Outstanding Balances</h3>
            <button type="button" class="btn btn-sm btn-ghost" id="dash-all-out">View all shops</button>
          </div>
          ${d.top_outstanding.length === 0 ? `<div class="empty-state">${Icons.wallet}<p>No outstanding dues.</p></div>` : `
            <div class="table-wrap">
              <table class="data-table">
                <thead><tr><th>Shop</th><th>Area</th><th class="text-right">Balance Due</th></tr></thead>
                <tbody>
                  ${d.top_outstanding.map((s) => `
                    <tr data-dash-shop-id="${s.shop_id}" style="cursor:pointer;">
                      <td><div class="fw-600">${e(s.shop_name)}</div><div class="text-muted font-mono" style="font-size:12px;">${e(s.shop_code)}</div></td>
                      <td class="text-muted">${e(s.area)}</td>
                      <td class="text-right fw-700 text-danger nowrap">${App.formatINR(s.outstanding_paise)}</td>
                    </tr>
                  `).join('')}
                </tbody>
              </table>
            </div>
          `}
        </div>
      </div>

      ${d.low_stock_products.length > 0 ? `
        <div class="card">
          <div class="card-header">
            <h3>Low Stock Alerts</h3>
            <button type="button" class="btn btn-sm btn-ghost" id="dash-manage-stock">Manage stock</button>
          </div>
          <div class="table-wrap">
            <table class="data-table">
              <thead><tr><th>Product</th><th>SKU</th><th class="text-right">Available</th><th class="text-right">Alert Level</th></tr></thead>
              <tbody>
                ${d.low_stock_products.map((p) => `
                  <tr>
                    <td class="fw-600">${e(p.name)} <span class="text-muted" style="font-weight:400;">(${e(p.unit)})</span></td>
                    <td class="font-mono text-muted">${e(p.sku)}</td>
                    <td class="text-right fw-800 ${p.stock_qty === 0 ? 'text-danger' : 'text-amber'}">${p.stock_qty}</td>
                    <td class="text-right text-muted">${p.low_stock_threshold}</td>
                  </tr>
                `).join('')}
              </tbody>
            </table>
          </div>
        </div>
      ` : ''}
    `;

    container.querySelector('#dash-go-reports').addEventListener('click', () => App.navigate('admin', { adminSection: 'reports' }));
    container.querySelector('#dash-record-pay').addEventListener('click', () => openRecordPaymentModal(null, () => loadAdminDashboard(container)));
    container.querySelector('#dash-all-orders').addEventListener('click', () => App.navigate('admin', { adminSection: 'orders' }));
    container.querySelector('#dash-all-out').addEventListener('click', () => App.navigate('admin', { adminSection: 'shops', adminFilterShopStatus: 'active' }));
    container.querySelector('#dash-low-stock-card').addEventListener('click', () => App.navigate('admin', { adminSection: 'products' }));
    container.querySelector('#dash-manage-stock')?.addEventListener('click', () => App.navigate('admin', { adminSection: 'products' }));

    container.querySelectorAll('[data-dash-shops]').forEach((el) => {
      el.addEventListener('click', () => App.navigate('admin', { adminSection: 'shops', adminFilterShopStatus: el.dataset.dashShops }));
    });
    container.querySelectorAll('[data-dash-order]').forEach((el) => {
      el.addEventListener('click', () => openAdminOrderModal(Number(el.dataset.dashOrder), () => loadAdminDashboard(container)));
    });
    container.querySelectorAll('[data-dash-shop-id]').forEach((el) => {
      el.addEventListener('click', () => openShopDetailModal(Number(el.dataset.dashShopId), () => loadAdminDashboard(container)));
    });

    container.querySelectorAll('[data-quick-approve]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        btn.disabled = true;
        try {
          const res = await App.api(`/api/admin/shops/${btn.dataset.quickApprove}/status`, {
            method: 'PATCH',
            body: { status: 'active' },
          });
          App.toast(res.message);
          loadAdminDashboard(container);
        } catch (err) {
          App.toast(err.message, 'error');
          btn.disabled = false;
        }
      });
    });

    container.querySelectorAll('[data-quick-reject]').forEach((btn) => {
      btn.addEventListener('click', () => {
        App.confirmAction({
          title: 'Reject Registration',
          message: `Are you sure you want to reject "${btn.dataset.name}"? They will not be able to browse prices or place orders.`,
          confirmLabel: 'Reject',
          onConfirm: async () => {
            const res = await App.api(`/api/admin/shops/${btn.dataset.quickReject}/status`, {
              method: 'PATCH',
              body: { status: 'rejected' },
            });
            App.toast(res.message);
            loadAdminDashboard(container);
          },
        });
      });
    });
  } catch (err) {
    container.innerHTML = `<div class="alert alert-error">${Icons.alert}<span>${App.esc(err.message)}</span></div>`;
  }
}

// -------------------- 2. RETAIL SHOPS --------------------
async function loadAdminShops(container) {
  let page = 1;
  let search = '';
  let status = App.state.adminFilterShopStatus || '';
  let area = 'all';
  let sort = 'pending_first';
  let areasLoaded = false;

  container.innerHTML = `
    <div class="page-header">
      <div>
        <h2>Retail Shops Directory</h2>
        <p>Search, approve, edit, deactivate, or review full account records for all retail shops.</p>
      </div>
    </div>

    <div class="card">
      <div class="filter-bar">
        <input type="search" class="form-control search-input" id="shop-search" placeholder="Search shop name, owner, mobile, GST, code…" />
        <select class="form-control" id="shop-status-filter">
          <option value="">All Statuses</option>
          <option value="pending" ${status === 'pending' ? 'selected' : ''}>Pending Approval</option>
          <option value="active" ${status === 'active' ? 'selected' : ''}>Active</option>
          <option value="inactive" ${status === 'inactive' ? 'selected' : ''}>Inactive</option>
          <option value="rejected" ${status === 'rejected' ? 'selected' : ''}>Rejected</option>
        </select>
        <select class="form-control" id="shop-area-filter"><option value="all">All Areas</option></select>
        <select class="form-control" id="shop-sort">
          <option value="pending_first">Pending First</option>
          <option value="outstanding_desc">Highest Balance</option>
          <option value="name">Name (A–Z)</option>
          <option value="recent">Newest First</option>
        </select>
      </div>
      <div id="shops-table-wrap"><div class="boot-screen" style="min-height:160px;"><div class="boot-spinner"></div></div></div>
    </div>
  `;

  async function fetchShops() {
    const wrap = container.querySelector('#shops-table-wrap');
    const qs = new URLSearchParams({ page: String(page), limit: '25', sort });
    if (search) qs.set('q', search);
    if (status) qs.set('status', status);
    if (area && area !== 'all') qs.set('area', area);

    try {
      const data = await App.api(`/api/admin/shops?${qs}`);
      if (!areasLoaded) {
        areasLoaded = true;
        const areaSel = container.querySelector('#shop-area-filter');
        areaSel.innerHTML = `<option value="all">All Areas</option>` +
          data.areas.map((a) => `<option value="${App.esc(a)}">${App.esc(a)}</option>`).join('');
      }
      if (data.shops.length === 0) {
        wrap.innerHTML = `<div class="empty-state">${Icons.store}<h4>No retail shops found</h4><p>Try clearing search or filters.</p></div>`;
        return;
      }
      const e = (v) => App.esc(v);
      wrap.innerHTML = `
        <div class="table-wrap">
          <table class="data-table">
            <thead>
              <tr><th>Shop</th><th>Owner &amp; Mobile</th><th>Area</th><th>Status</th><th class="text-right">Outstanding</th><th class="text-right">Actions</th></tr>
            </thead>
            <tbody>
              ${data.shops.map((s) => `
                <tr>
                  <td>
                    <div class="fw-700">${e(s.shop_name)} ${s.is_demo ? '<span class="badge badge-demo">DEMO</span>' : ''}</div>
                    <div class="font-mono text-muted" style="font-size:12px;">${e(s.shop_code)}${s.gst_number ? ` · ${e(s.gst_number)}` : ''}</div>
                  </td>
                  <td>
                    <div>${e(s.owner_name)}</div>
                    <div style="font-size:12.5px;"><a href="tel:${e(s.mobile)}">${e(s.mobile)}</a></div>
                  </td>
                  <td>${e(s.area)}</td>
                  <td>${App.statusBadge(s.status)}</td>
                  <td class="text-right fw-700 nowrap ${s.outstanding_paise > 0 ? 'text-danger' : 'text-success'}">
                    ${App.formatINR(s.outstanding_paise)}
                  </td>
                  <td class="text-right nowrap">
                    ${s.status === 'pending' ? `<button type="button" class="btn btn-sm btn-success" data-shop-approve="${s.id}">Approve</button>` : ''}
                    <button type="button" class="btn btn-sm btn-outline" data-shop-open="${s.id}">Manage</button>
                  </td>
                </tr>
              `).join('')}
            </tbody>
          </table>
        </div>
        ${PaginationHelpers.renderPaginationHtml(data.pagination)}
      `;

      wrap.querySelectorAll('[data-shop-open]').forEach((btn) => {
        btn.addEventListener('click', () => openShopDetailModal(Number(btn.dataset.shopOpen), fetchShops));
      });
      wrap.querySelectorAll('[data-shop-approve]').forEach((btn) => {
        btn.addEventListener('click', async () => {
          btn.disabled = true;
          try {
            const res = await App.api(`/api/admin/shops/${btn.dataset.shopApprove}/status`, {
              method: 'PATCH',
              body: { status: 'active' },
            });
            App.toast(res.message);
            fetchShops();
          } catch (err) {
            App.toast(err.message, 'error');
            btn.disabled = false;
          }
        });
      });
      PaginationHelpers.bindPagination(wrap, (p) => { page = p; fetchShops(); });
    } catch (err) {
      wrap.innerHTML = `<div class="alert alert-error" style="margin:16px;">${Icons.alert}<span>${App.esc(err.message)}</span></div>`;
    }
  }

  let debounce = null;
  container.querySelector('#shop-search').addEventListener('input', (ev) => {
    clearTimeout(debounce);
    debounce = setTimeout(() => { search = ev.target.value.trim(); page = 1; fetchShops(); }, 220);
  });
  container.querySelector('#shop-status-filter').addEventListener('change', (ev) => { status = ev.target.value; page = 1; fetchShops(); });
  container.querySelector('#shop-area-filter').addEventListener('change', (ev) => { area = ev.target.value; page = 1; fetchShops(); });
  container.querySelector('#shop-sort').addEventListener('change', (ev) => { sort = ev.target.value; page = 1; fetchShops(); });

  fetchShops();
}

async function openShopDetailModal(shopId, onUpdated) {
  try {
    const data = await App.api(`/api/admin/shops/${shopId}`);
    const s = data.shop;
    const e = (v) => App.esc(v);

    const statusButtons = [];
    if (s.status !== 'active') statusButtons.push(`<button type="button" class="btn btn-sm btn-success" data-set-status="active">${s.status === 'pending' ? 'Approve & Activate' : 'Activate'}</button>`);
    if (s.status === 'pending') statusButtons.push(`<button type="button" class="btn btn-sm btn-danger" data-set-status="rejected">Reject</button>`);
    if (s.status === 'active') statusButtons.push(`<button type="button" class="btn btn-sm btn-outline" data-set-status="inactive">Deactivate</button>`);

    App.openModal({
      title: `${s.shop_name} (${s.shop_code})`,
      large: true,
      bodyHtml: `
        <div style="display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:10px;margin-bottom:14px;">
          <div class="actions-row">
            ${App.statusBadge(s.status)}
            ${s.is_demo ? '<span class="badge badge-demo">DEMO</span>' : ''}
            <a href="tel:${e(s.mobile)}" class="btn btn-sm btn-outline">${Icons.phone}<span>${e(s.mobile)}</span></a>
          </div>
          <div class="actions-row">
            ${statusButtons.join('')}
            <button type="button" class="btn btn-sm btn-primary" id="shop-det-pay">${Icons.plus}<span>Payment</span></button>
          </div>
        </div>

        <div class="stats-grid" style="margin-bottom:16px;">
          <div class="stat-card"><span class="stat-label">Opening Bal.</span><div class="stat-value" style="font-size:18px;">${App.formatINR(s.opening_balance_paise)}</div></div>
          <div class="stat-card"><span class="stat-label">Total Billed</span><div class="stat-value" style="font-size:18px;">${App.formatINR(s.total_billed_paise)}</div></div>
          <div class="stat-card"><span class="stat-label">Total Paid</span><div class="stat-value text-success" style="font-size:18px;">${App.formatINR(s.total_paid_paise)}</div></div>
          <div class="stat-card"><span class="stat-label">Outstanding</span><div class="stat-value ${s.outstanding_paise > 0 ? 'text-danger' : 'text-success'}" style="font-size:18px;">${App.formatINR(s.outstanding_paise)}</div></div>
        </div>

        <form id="edit-shop-form" style="border:1px solid var(--slate-200);border-radius:10px;padding:14px;margin-bottom:16px;background:var(--slate-50);">
          <div style="font-weight:700;margin-bottom:10px;color:var(--navy-950);">Edit Shop Profile &amp; Credit Settings</div>
          <div class="form-grid">
            <div class="form-group"><label class="form-label">Shop Name *</label><input class="form-control" name="shop_name" value="${e(s.shop_name)}" required /></div>
            <div class="form-group"><label class="form-label">Owner Name *</label><input class="form-control" name="owner_name" value="${e(s.owner_name)}" required /></div>
            <div class="form-group"><label class="form-label">Mobile *</label><input class="form-control" name="mobile" value="${e(s.mobile)}" required /></div>
            <div class="form-group"><label class="form-label">Area *</label><input class="form-control" name="area" value="${e(s.area)}" required /></div>
            <div class="form-group col-span-2"><label class="form-label">Address *</label><input class="form-control" name="address" value="${e(s.address)}" required /></div>
            <div class="form-group"><label class="form-label">Email</label><input class="form-control" name="email" type="email" value="${e(s.email || '')}" /></div>
            <div class="form-group"><label class="form-label">GST Number</label><input class="form-control" name="gst_number" maxlength="15" value="${e(s.gst_number || '')}" style="text-transform:uppercase;" /></div>
            <div class="form-group"><label class="form-label">Opening Balance (₹)</label><input class="form-control" name="opening_balance" type="number" step="0.01" value="${(s.opening_balance_paise / 100).toFixed(2)}" /></div>
            <div class="form-group"><label class="form-label">Credit Limit (₹, 0 = no limit)</label><input class="form-control" name="credit_limit" type="number" step="0.01" min="0" value="${(s.credit_limit_paise / 100).toFixed(2)}" /></div>
            <div class="form-group col-span-2"><label class="form-label">Internal Admin Notes</label><input class="form-control" name="admin_notes" value="${e(s.admin_notes || '')}" placeholder="Visible only to admin" /></div>
          </div>
          <div style="display:flex;flex-wrap:wrap;justify-content:space-between;gap:8px;margin-top:12px;">
            <div class="actions-row">
              <button type="button" class="btn btn-sm btn-outline" id="shop-reset-pw">${Icons.lock}<span>Reset Password</span></button>
              <button type="button" class="btn btn-sm btn-danger" id="shop-delete-btn">Remove Shop</button>
            </div>
            <button type="submit" class="btn btn-sm btn-primary">Save Changes</button>
          </div>
        </form>

        <div style="margin-bottom:14px;">
          <h4 style="margin-bottom:8px;">Recent Orders (${data.orders.length})</h4>
          ${data.orders.length === 0 ? '<p class="text-muted" style="font-size:13.5px;">No orders yet.</p>' : `
            <div class="table-wrap" style="border:1px solid var(--slate-200);border-radius:8px;">
              <table class="data-table">
                <thead><tr><th>Order #</th><th>Date</th><th>Status</th><th class="text-right">Total</th></tr></thead>
                <tbody>
                  ${data.orders.slice(0, 10).map((o) => `
                    <tr data-modal-order="${o.id}" style="cursor:pointer;">
                      <td class="font-mono fw-600">${e(o.order_number)}</td>
                      <td class="nowrap text-muted">${App.formatDate(o.created_at)}</td>
                      <td>${App.statusBadge(o.status)}</td>
                      <td class="text-right fw-700">${App.formatINR(o.total_paise)}</td>
                    </tr>
                  `).join('')}
                </tbody>
              </table>
            </div>
          `}
        </div>

        <div>
          <h4 style="margin-bottom:8px;">Payment History (${data.payments.length})</h4>
          ${data.payments.length === 0 ? '<p class="text-muted" style="font-size:13.5px;">No payments yet.</p>' : `
            <div class="table-wrap" style="border:1px solid var(--slate-200);border-radius:8px;">
              <table class="data-table">
                <thead><tr><th>Receipt #</th><th>Date</th><th>Mode</th><th class="text-right">Amount</th></tr></thead>
                <tbody>
                  ${data.payments.slice(0, 10).map((p) => `
                    <tr style="${p.is_voided ? 'opacity:0.55;text-decoration:line-through;' : ''}">
                      <td class="font-mono fw-600">${e(p.receipt_number)}</td>
                      <td class="nowrap text-muted">${App.formatDate(p.payment_date)}</td>
                      <td>${e(App.modeLabel(p.payment_mode))}</td>
                      <td class="text-right fw-700 text-success">${App.formatINR(p.amount_paise)}</td>
                    </tr>
                  `).join('')}
                </tbody>
              </table>
            </div>
          `}
        </div>
      `,
      footerHtml: `<button type="button" class="btn btn-outline" data-modal-close>Close</button>`,
      onOpen: (root) => {
        root.querySelectorAll('[data-set-status]').forEach((btn) => {
          btn.addEventListener('click', async () => {
            btn.disabled = true;
            try {
              const res = await App.api(`/api/admin/shops/${shopId}/status`, {
                method: 'PATCH',
                body: { status: btn.dataset.setStatus },
              });
              App.toast(res.message);
              if (onUpdated) onUpdated();
              openShopDetailModal(shopId, onUpdated);
            } catch (err) {
              App.toast(err.message, 'error');
              btn.disabled = false;
            }
          });
        });

        root.querySelector('#shop-det-pay').addEventListener('click', () => {
          openRecordPaymentModal(shopId, () => {
            if (onUpdated) onUpdated();
            openShopDetailModal(shopId, onUpdated);
          });
        });

        root.querySelectorAll('[data-modal-order]').forEach((row) => {
          row.addEventListener('click', () => openAdminOrderModal(Number(row.dataset.modalOrder), onUpdated));
        });

        root.querySelector('#edit-shop-form').addEventListener('submit', async (ev) => {
          ev.preventDefault();
          const f = ev.target;
          try {
            const res = await App.api(`/api/admin/shops/${shopId}`, {
              method: 'PUT',
              body: {
                shop_name: f.shop_name.value.trim(),
                owner_name: f.owner_name.value.trim(),
                mobile: f.mobile.value.trim(),
                area: f.area.value.trim(),
                address: f.address.value.trim(),
                email: f.email.value.trim(),
                gst_number: f.gst_number.value.trim().toUpperCase(),
                opening_balance: f.opening_balance.value,
                credit_limit: f.credit_limit.value,
                admin_notes: f.admin_notes.value.trim(),
              },
            });
            App.toast(res.message);
            if (onUpdated) onUpdated();
            openShopDetailModal(shopId, onUpdated);
          } catch (err) {
            App.toast(err.message, 'error');
          }
        });

        root.querySelector('#shop-reset-pw').addEventListener('click', () => {
          App.openModal({
            title: `Reset Password — ${s.shop_name}`,
            bodyHtml: `
              <form id="reset-pw-form">
                <p class="text-muted" style="font-size:13.5px;margin-bottom:12px;">Existing logins for this shop will be signed out immediately.</p>
                <div class="form-group">
                  <label class="form-label">New Password (min. 8 characters)</label>
                  <input class="form-control" name="new_password" type="password" minlength="8" required />
                </div>
              </form>
            `,
            footerHtml: `
              <button type="button" class="btn btn-outline" data-modal-close>Cancel</button>
              <button type="button" class="btn btn-primary" id="do-reset-pw">Reset Password</button>
            `,
            onOpen: (mr) => {
              mr.querySelector('#do-reset-pw').addEventListener('click', async () => {
                const pw = mr.querySelector('input[name="new_password"]').value;
                try {
                  const res = await App.api(`/api/admin/shops/${shopId}/reset-password`, {
                    method: 'POST',
                    body: { new_password: pw },
                  });
                  App.toast(res.message);
                  App.closeModal();
                } catch (err) {
                  App.toast(err.message, 'error');
                }
              });
            },
          });
        });

        root.querySelector('#shop-delete-btn').addEventListener('click', () => {
          App.confirmAction({
            title: 'Permanently Remove Shop Account?',
            message: `Remove "${s.shop_name}" (${s.shop_code}) and all its orders/payments? If you want to keep accounting history, use "Deactivate" instead.`,
            confirmLabel: 'Yes, Remove Permanently',
            onConfirm: async () => {
              const res = await App.api(`/api/admin/shops/${shopId}`, { method: 'DELETE' });
              App.toast(res.message);
              if (onUpdated) onUpdated();
            },
          });
        });
      },
    });
  } catch (err) {
    App.toast(err.message, 'error');
  }
}

// -------------------- 3. PRODUCTS & STOCK --------------------
async function loadAdminProducts(container) {
  let search = '';
  let category = 'all';
  let stock = '';
  let categoriesLoaded = false;

  container.innerHTML = `
    <div class="page-header">
      <div>
        <h2>Products &amp; Stock</h2>
        <p>Manage Astral Adhesives wholesale catalog, prices, GST %, and live stock.</p>
      </div>
      <button type="button" class="btn btn-primary" id="add-prod-btn">${Icons.plus}<span>Add Product</span></button>
    </div>

    <div class="card">
      <div class="filter-bar">
        <input type="search" class="form-control search-input" id="admin-prod-search" placeholder="Search product name, SKU, or unit…" />
        <select class="form-control" id="admin-prod-cat"><option value="all">All Categories</option></select>
        <select class="form-control" id="admin-prod-stock">
          <option value="">All Stock Levels</option>
          <option value="low">Low Stock</option>
          <option value="out">Out of Stock</option>
        </select>
      </div>
      <div id="admin-prod-wrap"><div class="boot-screen" style="min-height:160px;"><div class="boot-spinner"></div></div></div>
    </div>
  `;

  async function fetchProducts() {
    const wrap = container.querySelector('#admin-prod-wrap');
    const qs = new URLSearchParams();
    if (search) qs.set('q', search);
    if (category && category !== 'all') qs.set('category', category);
    if (stock) qs.set('stock', stock);
    try {
      const data = await App.api(`/api/admin/products?${qs}`);
      if (!categoriesLoaded) {
        categoriesLoaded = true;
        container.querySelector('#admin-prod-cat').innerHTML = `<option value="all">All Categories</option>` +
          data.categories.map((c) => `<option value="${App.esc(c)}">${App.esc(c)}</option>`).join('');
      }
      if (data.products.length === 0) {
        wrap.innerHTML = `<div class="empty-state">${Icons.box}<h4>No products found</h4><p>Click "Add Product" to create your first item.</p></div>`;
        return;
      }
      const e = (v) => App.esc(v);
      wrap.innerHTML = `
        <div class="table-wrap">
          <table class="data-table">
            <thead>
              <tr><th>Product</th><th>Category</th><th class="text-right">Wholesale</th><th class="text-right">GST</th><th class="text-right">Stock</th><th>Status</th><th class="text-right">Actions</th></tr>
            </thead>
            <tbody>
              ${data.products.map((p) => {
                const stockClass = p.stock_qty === 0 ? 'text-danger' : (p.stock_qty <= p.low_stock_threshold ? 'text-amber' : 'text-success');
                return `
                  <tr>
                    <td>
                      <div class="product-thumb-cell">
                        <div class="product-thumb">
                          ${p.image_url
                            ? `<img src="${e(p.image_url)}" alt="${e(p.name)}" loading="lazy" />`
                            : Icons.box}
                        </div>
                        <div>
                          <div class="fw-700">${e(p.name)} ${p.is_demo ? '<span class="badge badge-demo">DEMO</span>' : ''}</div>
                          <div class="text-muted" style="font-size:12px;"><span class="font-mono">${e(p.sku)}</span> &middot; ${e(p.unit)}</div>
                        </div>
                      </div>
                    </td>
                    <td>${e(p.category)}</td>
                    <td class="text-right fw-700 nowrap">${App.formatINR(p.wholesale_price_paise)}</td>
                    <td class="text-right">${p.gst_percent}%</td>
                    <td class="text-right fw-800 ${stockClass}">${p.stock_qty}</td>
                    <td>${p.is_active ? '<span class="badge badge-active">Active</span>' : '<span class="badge badge-inactive">Hidden</span>'}</td>
                    <td class="text-right nowrap">
                      <button type="button" class="btn btn-sm btn-outline" data-stock-adj="${p.id}" data-prod='${e(JSON.stringify({ id: p.id, name: p.name, sku: p.sku, stock_qty: p.stock_qty, unit: p.unit }))}'>Stock +/-</button>
                      <button type="button" class="btn btn-sm btn-outline" data-edit-prod="${p.id}" data-prod='${e(JSON.stringify(p))}'>Edit</button>
                    </td>
                  </tr>
                `;
              }).join('')}
            </tbody>
          </table>
        </div>
      `;

      wrap.querySelectorAll('[data-edit-prod]').forEach((btn) => {
        btn.addEventListener('click', () => openProductModal(JSON.parse(btn.dataset.prod), fetchProducts));
      });
      wrap.querySelectorAll('[data-stock-adj]').forEach((btn) => {
        btn.addEventListener('click', () => openStockModal(JSON.parse(btn.dataset.prod), fetchProducts));
      });
    } catch (err) {
      wrap.innerHTML = `<div class="alert alert-error" style="margin:16px;">${Icons.alert}<span>${App.esc(err.message)}</span></div>`;
    }
  }

  container.querySelector('#add-prod-btn').addEventListener('click', () => openProductModal(null, fetchProducts));
  let debounce = null;
  container.querySelector('#admin-prod-search').addEventListener('input', (ev) => {
    clearTimeout(debounce);
    debounce = setTimeout(() => { search = ev.target.value.trim(); fetchProducts(); }, 220);
  });
  container.querySelector('#admin-prod-cat').addEventListener('change', (ev) => { category = ev.target.value; fetchProducts(); });
  container.querySelector('#admin-prod-stock').addEventListener('change', (ev) => { stock = ev.target.value; fetchProducts(); });

  fetchProducts();
}

function openProductModal(existing, onSaved) {
  const p = existing || {};
  const e = (v) => App.esc(v);

  App.openModal({
    title: existing ? `Edit Product — ${p.name}` : 'Add New Product',
    large: true,
    bodyHtml: `
      <form id="product-form">
        <div class="form-grid">
          <div class="form-group"><label class="form-label">SKU Code *</label><input class="form-control font-mono" name="sku" value="${e(p.sku || '')}" required placeholder="e.g. AST-BT-100G" style="text-transform:uppercase;" /></div>
          <div class="form-group"><label class="form-label">Category *</label><input class="form-control" name="category" value="${e(p.category || '')}" required placeholder="e.g. Epoxy Adhesives" /></div>
          <div class="form-group col-span-2"><label class="form-label">Product Name *</label><input class="form-control" name="name" value="${e(p.name || '')}" required placeholder="e.g. Bondtite Fast & Clear" /></div>
          <div class="form-group"><label class="form-label">Pack Size / Unit *</label><input class="form-control" name="unit" value="${e(p.unit || '')}" required placeholder="e.g. 90 g Tube, 1 kg Set" /></div>
          <div class="form-group"><label class="form-label">HSN Code</label><input class="form-control" name="hsn_code" value="${e(p.hsn_code || '')}" placeholder="e.g. 3506" /></div>
          <div class="form-group"><label class="form-label">Wholesale Price (₹, excl. GST) *</label><input class="form-control" name="wholesale_price" type="number" step="0.01" min="0.01" value="${p.wholesale_price_paise !== undefined ? (p.wholesale_price_paise / 100).toFixed(2) : ''}" required /></div>
          <div class="form-group"><label class="form-label">MRP (₹)</label><input class="form-control" name="mrp" type="number" step="0.01" min="0" value="${p.mrp_paise !== undefined ? (p.mrp_paise / 100).toFixed(2) : '0'}" /></div>
          <div class="form-group"><label class="form-label">GST %</label><input class="form-control" name="gst_percent" type="number" step="0.5" min="0" max="28" value="${p.gst_percent ?? 18}" /></div>
          <div class="form-group"><label class="form-label">Low Stock Alert Level</label><input class="form-control" name="low_stock_threshold" type="number" min="0" value="${p.low_stock_threshold ?? 10}" /></div>
          ${existing ? '' : `<div class="form-group"><label class="form-label">Opening Stock Qty</label><input class="form-control" name="stock_qty" type="number" min="0" value="0" /></div>`}
          <div class="form-group">
            <label class="form-label">Visibility</label>
            <select class="form-control" name="is_active">
              <option value="1" ${p.is_active === 0 ? '' : 'selected'}>Active (Visible to shops)</option>
              <option value="0" ${p.is_active === 0 ? 'selected' : ''}>Hidden</option>
            </select>
          </div>
          <div class="form-group col-span-2"><label class="form-label">Image Path / URL <span class="optional">(Optional — e.g. /images/products/bondtite-pro.webp)</span></label><input class="form-control" name="image_url" value="${e(p.image_url || '')}" placeholder="/images/products/..." /></div>
          <div class="form-group col-span-2"><label class="form-label">Description</label><textarea class="form-control" name="description" placeholder="Optional product details">${e(p.description || '')}</textarea></div>
        </div>
      </form>
    `,
    footerHtml: `
      <button type="button" class="btn btn-outline" data-modal-close>Cancel</button>
      <button type="button" class="btn btn-primary" id="save-prod-btn">${existing ? 'Save Product' : 'Create Product'}</button>
    `,
    onOpen: (root) => {
      root.querySelector('#save-prod-btn').addEventListener('click', async () => {
        const f = root.querySelector('#product-form');
        const payload = {
          sku: f.sku.value.trim().toUpperCase(),
          category: f.category.value.trim(),
          name: f.name.value.trim(),
          unit: f.unit.value.trim(),
          hsn_code: f.hsn_code.value.trim(),
          wholesale_price: f.wholesale_price.value,
          mrp: f.mrp.value || '0',
          gst_percent: f.gst_percent.value,
          low_stock_threshold: f.low_stock_threshold.value,
          is_active: f.is_active.value === '1',
          image_url: f.image_url.value.trim(),
          description: f.description.value.trim(),
        };
        if (!existing && f.stock_qty) payload.stock_qty = f.stock_qty.value || '0';
        try {
          const res = existing
            ? await App.api(`/api/admin/products/${existing.id}`, { method: 'PUT', body: payload })
            : await App.api('/api/admin/products', { method: 'POST', body: payload });
          App.toast(res.message);
          App.closeModal();
          if (onSaved) onSaved();
        } catch (err) {
          App.toast(err.message, 'error');
        }
      });
    },
  });
}

async function openStockModal(prod, onSaved) {
  let historyHtml = '<p class="text-muted">Loading movement history…</p>';
  const modal = App.openModal({
    title: `Adjust Stock — ${prod.name}`,
    bodyHtml: `
      <div class="alert alert-info">
        ${Icons.box}
        <span>Current Stock: <strong>${prod.stock_qty}</strong> ${App.esc(prod.unit)} (<span class="font-mono">${App.esc(prod.sku)}</span>)</span>
      </div>
      <form id="stock-adj-form">
        <div class="form-grid">
          <div class="form-group">
            <label class="form-label">Change Quantity *</label>
            <input class="form-control" name="change_qty" type="number" required placeholder="e.g. 50 or -5" />
            <span class="form-hint">Use positive to add stock, negative to subtract.</span>
          </div>
          <div class="form-group">
            <label class="form-label">Reason</label>
            <select class="form-control" name="reason">
              <option value="restock">New Stock Received</option>
              <option value="adjustment">Manual Count Adjustment</option>
              <option value="return">Customer Return</option>
            </select>
          </div>
          <div class="form-group col-span-2">
            <label class="form-label">Notes</label>
            <input class="form-control" name="notes" placeholder="e.g. Supplier invoice #, damage note" />
          </div>
        </div>
      </form>
      <div style="margin-top:16px;" id="stock-history-box">${historyHtml}</div>
    `,
    footerHtml: `
      <button type="button" class="btn btn-outline" data-modal-close>Close</button>
      <button type="button" class="btn btn-primary" id="save-stock-btn">Update Stock</button>
    `,
    onOpen: (root) => {
      root.querySelector('#save-stock-btn').addEventListener('click', async () => {
        const f = root.querySelector('#stock-adj-form');
        try {
          const res = await App.api(`/api/admin/products/${prod.id}/stock`, {
            method: 'POST',
            body: {
              change_qty: f.change_qty.value,
              reason: f.reason.value,
              notes: f.notes.value.trim(),
            },
          });
          App.toast(res.message);
          App.closeModal();
          if (onSaved) onSaved();
        } catch (err) {
          App.toast(err.message, 'error');
        }
      });
    },
  });

  try {
    const data = await App.api(`/api/admin/products/${prod.id}/movements`);
    const box = modal.querySelector('#stock-history-box');
    if (!box) return;
    if (data.movements.length === 0) {
      box.innerHTML = '<p class="text-muted" style="font-size:13px;">No stock movements recorded yet.</p>';
      return;
    }
    box.innerHTML = `
      <h4 style="margin-bottom:8px;">Recent Stock History</h4>
      <div class="table-wrap" style="border:1px solid var(--slate-200);border-radius:8px;max-height:220px;">
        <table class="data-table">
          <thead><tr><th>Date</th><th>Reason</th><th class="text-right">Change</th><th class="text-right">Balance</th></tr></thead>
          <tbody>
            ${data.movements.map((m) => `
              <tr>
                <td class="nowrap text-muted" style="font-size:12.5px;">${App.formatDate(m.created_at)}</td>
                <td style="font-size:12.5px;"><div>${App.esc(m.reason)}</div><div class="text-muted">${App.esc(m.notes || '')}</div></td>
                <td class="text-right fw-700 ${m.change_qty >= 0 ? 'text-success' : 'text-danger'}">${m.change_qty > 0 ? '+' : ''}${m.change_qty}</td>
                <td class="text-right">${m.balance_after}</td>
              </tr>
            `).join('')}
          </tbody>
        </table>
      </div>
    `;
  } catch {
    // ignore
  }
}

// -------------------- 4. ORDERS --------------------
async function loadAdminOrders(container) {
  let page = 1;
  let search = '';
  let status = '';
  let fromDate = '';
  let toDate = '';

  container.innerHTML = `
    <div class="page-header">
      <div>
        <h2>Orders</h2>
        <p>Review incoming orders, update status (Pending → Confirmed → Dispatched → Delivered), and print invoices.</p>
      </div>
    </div>

    <div class="card">
      <div class="filter-bar">
        <input type="search" class="form-control search-input" id="ord-search" placeholder="Search order #, shop name, or mobile…" />
        <select class="form-control" id="ord-status">
          <option value="">All Statuses</option>
          <option value="pending">Pending</option>
          <option value="confirmed">Confirmed</option>
          <option value="dispatched">Dispatched</option>
          <option value="delivered">Delivered</option>
          <option value="cancelled">Cancelled</option>
        </select>
        <input type="date" class="form-control" id="ord-from" title="From date" />
        <input type="date" class="form-control" id="ord-to" title="To date" />
      </div>
      <div id="admin-orders-wrap"><div class="boot-screen" style="min-height:160px;"><div class="boot-spinner"></div></div></div>
    </div>
  `;

  async function fetchOrders() {
    const wrap = container.querySelector('#admin-orders-wrap');
    const qs = new URLSearchParams({ page: String(page), limit: '25' });
    if (search) qs.set('q', search);
    if (status) qs.set('status', status);
    if (fromDate) qs.set('from', fromDate);
    if (toDate) qs.set('to', toDate);
    try {
      const data = await App.api(`/api/admin/orders?${qs}`);
      if (data.orders.length === 0) {
        wrap.innerHTML = `<div class="empty-state">${Icons.orders}<h4>No orders found</h4><p>Orders placed by retail shops will appear here.</p></div>`;
        return;
      }
      const e = (v) => App.esc(v);
      wrap.innerHTML = `
        <div class="table-wrap">
          <table class="data-table">
            <thead>
              <tr><th>Order #</th><th>Shop</th><th>Date</th><th>Items</th><th>Status</th><th class="text-right">Total</th><th class="text-right">Action</th></tr>
            </thead>
            <tbody>
              ${data.orders.map((o) => `
                <tr>
                  <td class="font-mono fw-700">${e(o.order_number)} ${o.is_demo ? '<span class="badge badge-demo">DEMO</span>' : ''}</td>
                  <td><div class="fw-600">${e(o.shop_name)}</div><div class="text-muted" style="font-size:12px;">${e(o.area)} &middot; ${e(o.mobile)}</div></td>
                  <td class="nowrap text-muted">${App.formatDate(o.created_at)}</td>
                  <td>${o.item_count}</td>
                  <td>${App.statusBadge(o.status)}</td>
                  <td class="text-right fw-700 nowrap">${App.formatINR(o.total_paise)}</td>
                  <td class="text-right">
                    <button type="button" class="btn btn-sm btn-outline" data-manage-order="${o.id}">Manage</button>
                  </td>
                </tr>
              `).join('')}
            </tbody>
          </table>
        </div>
        ${PaginationHelpers.renderPaginationHtml(data.pagination)}
      `;
      wrap.querySelectorAll('[data-manage-order]').forEach((btn) => {
        btn.addEventListener('click', () => openAdminOrderModal(Number(btn.dataset.manageOrder), fetchOrders));
      });
      PaginationHelpers.bindPagination(wrap, (p) => { page = p; fetchOrders(); });
    } catch (err) {
      wrap.innerHTML = `<div class="alert alert-error" style="margin:16px;">${Icons.alert}<span>${App.esc(err.message)}</span></div>`;
    }
  }

  let debounce = null;
  container.querySelector('#ord-search').addEventListener('input', (ev) => {
    clearTimeout(debounce);
    debounce = setTimeout(() => { search = ev.target.value.trim(); page = 1; fetchOrders(); }, 220);
  });
  container.querySelector('#ord-status').addEventListener('change', (ev) => { status = ev.target.value; page = 1; fetchOrders(); });
  container.querySelector('#ord-from').addEventListener('change', (ev) => { fromDate = ev.target.value; page = 1; fetchOrders(); });
  container.querySelector('#ord-to').addEventListener('change', (ev) => { toDate = ev.target.value; page = 1; fetchOrders(); });

  fetchOrders();
}

async function openAdminOrderModal(orderId, onUpdated) {
  try {
    const data = await App.api(`/api/admin/orders/${orderId}`);
    const o = data.order;
    App.openModal({
      title: `Order ${o.order_number} — ${o.shop_name}`,
      large: true,
      bodyHtml: `
        <div class="no-print" style="background:var(--slate-50);border:1px solid var(--slate-200);border-radius:10px;padding:14px;margin-bottom:16px;">
          <form id="order-update-form">
            <div class="form-grid">
              <div class="form-group">
                <label class="form-label">Order Status</label>
                <select class="form-control" name="status">
                  ${['pending', 'confirmed', 'dispatched', 'delivered', 'cancelled'].map((st) => `
                    <option value="${st}" ${o.status === st ? 'selected' : ''}>${st.charAt(0).toUpperCase() + st.slice(1)}</option>
                  `).join('')}
                </select>
              </div>
              <div class="form-group">
                <label class="form-label">Discount (₹)</label>
                <input class="form-control" name="discount" type="number" step="0.01" min="0" value="${(o.discount_paise / 100).toFixed(2)}" />
              </div>
              <div class="form-group col-span-2">
                <label class="form-label">Agency Note (shown on receipt)</label>
                <input class="form-control" name="admin_notes" value="${App.esc(o.admin_notes || '')}" placeholder="e.g. Dispatched via auto rickshaw / driver name" />
              </div>
            </div>
            <div style="display:flex;flex-wrap:wrap;justify-content:space-between;gap:8px;margin-top:12px;">
              <button type="button" class="btn btn-sm btn-success" id="ord-record-pay">${Icons.plus}<span>Record Payment</span></button>
              <button type="submit" class="btn btn-sm btn-primary">Update Order</button>
            </div>
          </form>
        </div>
        ${App.renderInvoiceHtml(o, data.items, data.payments, data.agency)}
      `,
      footerHtml: `
        <button type="button" class="btn btn-outline" data-modal-close>Close</button>
        <button type="button" class="btn btn-primary" id="print-admin-order">${Icons.print}<span>Print Invoice</span></button>
      `,
      onOpen: (root) => {
        root.querySelector('#print-admin-order').addEventListener('click', () => window.print());
        root.querySelector('#ord-record-pay').addEventListener('click', () => {
          openRecordPaymentModal(o.shop_id, () => {
            if (onUpdated) onUpdated();
            openAdminOrderModal(orderId, onUpdated);
          }, o.id);
        });
        root.querySelector('#order-update-form').addEventListener('submit', async (ev) => {
          ev.preventDefault();
          const f = ev.target;
          try {
            const res = await App.api(`/api/admin/orders/${orderId}/status`, {
              method: 'PATCH',
              body: {
                status: f.status.value,
                discount: f.discount.value,
                admin_notes: f.admin_notes.value.trim(),
              },
            });
            App.toast(res.message);
            if (onUpdated) onUpdated();
            openAdminOrderModal(orderId, onUpdated);
          } catch (err) {
            App.toast(err.message, 'error');
          }
        });
      },
    });
  } catch (err) {
    App.toast(err.message, 'error');
  }
}

// -------------------- 5. PAYMENTS --------------------
async function openRecordPaymentModal(preselectShopId = null, onSaved = null, preselectOrderId = null) {
  try {
    const { shops } = await App.api('/api/admin/shops/options');
    const e = (v) => App.esc(v);

    App.openModal({
      title: 'Record Payment Received',
      bodyHtml: `
        <form id="record-pay-form">
          <div class="form-group">
            <label class="form-label">Retail Shop *</label>
            <select class="form-control" name="shop_id" required>
              <option value="">— Select shop —</option>
              ${shops.map((s) => `
                <option value="${s.id}" ${Number(preselectShopId) === s.id ? 'selected' : ''}>
                  ${e(s.shop_name)} (${e(s.shop_code)} · Due: ${App.formatINR(s.outstanding_paise)})
                </option>
              `).join('')}
            </select>
          </div>
          <div class="form-grid">
            <div class="form-group">
              <label class="form-label">Amount Received (₹) *</label>
              <input class="form-control" name="amount" type="number" step="0.01" min="0.01" required placeholder="e.g. 5000" />
            </div>
            <div class="form-group">
              <label class="form-label">Payment Mode *</label>
              <select class="form-control" name="payment_mode">
                <option value="cash">Cash</option>
                <option value="upi">UPI (PhonePe / GPay)</option>
                <option value="bank_transfer">Bank Transfer (NEFT/IMPS)</option>
                <option value="cheque">Cheque</option>
                <option value="other">Other</option>
              </select>
            </div>
            <div class="form-group">
              <label class="form-label">Payment Date *</label>
              <input class="form-control" name="payment_date" type="date" value="${App.todayIso()}" required />
            </div>
            <div class="form-group">
              <label class="form-label">Reference / UTR / Cheque #</label>
              <input class="form-control" name="reference_number" placeholder="Optional" />
            </div>
            <div class="form-group col-span-2">
              <label class="form-label">Notes</label>
              <input class="form-control" name="notes" placeholder="Optional remarks" />
            </div>
          </div>
        </form>
      `,
      footerHtml: `
        <button type="button" class="btn btn-outline" data-modal-close>Cancel</button>
        <button type="button" class="btn btn-success" id="save-pay-btn">${Icons.check}<span>Save Payment</span></button>
      `,
      onOpen: (root) => {
        root.querySelector('#save-pay-btn').addEventListener('click', async () => {
          const f = root.querySelector('#record-pay-form');
          const btn = root.querySelector('#save-pay-btn');
          btn.disabled = true;
          try {
            const payload = {
              shop_id: f.shop_id.value,
              order_id: preselectOrderId || null,
              amount: f.amount.value,
              payment_mode: f.payment_mode.value,
              payment_date: f.payment_date.value,
              reference_number: f.reference_number.value.trim(),
              notes: f.notes.value.trim(),
            };
            const res = await App.api('/api/admin/payments', { method: 'POST', body: payload });
            App.toast(res.message);
            App.closeModal();
            if (onSaved) onSaved();
          } catch (err) {
            App.toast(err.message, 'error');
            btn.disabled = false;
          }
        });
      },
    });
  } catch (err) {
    App.toast(err.message, 'error');
  }
}

async function loadAdminPayments(container) {
  let page = 1;
  let search = '';
  let mode = '';
  let fromDate = '';
  let toDate = '';

  container.innerHTML = `
    <div class="page-header">
      <div>
        <h2>Payments Ledger</h2>
        <p>Track all dealer collections. Mistakes are voided with a reason to maintain a clean audit trail.</p>
      </div>
      <button type="button" class="btn btn-success" id="pay-add-btn">${Icons.plus}<span>Record Payment</span></button>
    </div>

    <div class="card">
      <div class="filter-bar">
        <input type="search" class="form-control search-input" id="pay-search" placeholder="Search receipt #, shop name, or UTR…" />
        <select class="form-control" id="pay-mode">
          <option value="">All Modes</option>
          <option value="cash">Cash</option>
          <option value="upi">UPI</option>
          <option value="bank_transfer">Bank Transfer</option>
          <option value="cheque">Cheque</option>
          <option value="other">Other</option>
        </select>
        <input type="date" class="form-control" id="pay-from" />
        <input type="date" class="form-control" id="pay-to" />
      </div>
      <div id="admin-pay-wrap"><div class="boot-screen" style="min-height:160px;"><div class="boot-spinner"></div></div></div>
    </div>
  `;

  async function fetchPayments() {
    const wrap = container.querySelector('#admin-pay-wrap');
    const qs = new URLSearchParams({ page: String(page), limit: '25' });
    if (search) qs.set('q', search);
    if (mode) qs.set('mode', mode);
    if (fromDate) qs.set('from', fromDate);
    if (toDate) qs.set('to', toDate);
    try {
      const data = await App.api(`/api/admin/payments?${qs}`);
      if (data.payments.length === 0) {
        wrap.innerHTML = `<div class="empty-state">${Icons.wallet}<h4>No payments found</h4><p>Click "Record Payment" to add a receipt.</p></div>`;
        return;
      }
      const e = (v) => App.esc(v);
      wrap.innerHTML = `
        <div style="padding:10px 16px;background:var(--green-50);border-bottom:1px solid #a7f3d0;font-size:14px;font-weight:700;color:var(--green-700);">
          Total Active Payments (filtered): ${App.formatINR(data.total_amount_paise)}
        </div>
        <div class="table-wrap">
          <table class="data-table">
            <thead>
              <tr><th>Receipt #</th><th>Shop</th><th>Date</th><th>Mode</th><th>Reference</th><th class="text-right">Amount</th><th class="text-right">Action</th></tr>
            </thead>
            <tbody>
              ${data.payments.map((p) => `
                <tr style="${p.is_voided ? 'opacity:0.55;' : ''}">
                  <td class="font-mono fw-700">${e(p.receipt_number)} ${p.is_demo ? '<span class="badge badge-demo">DEMO</span>' : ''} ${p.is_voided ? '<span class="badge badge-red">VOIDED</span>' : ''}</td>
                  <td><div class="fw-600">${e(p.shop_name)}</div><div class="text-muted" style="font-size:12px;">${e(p.area)}</div></td>
                  <td class="nowrap">${App.formatDate(p.payment_date)}</td>
                  <td>${e(App.modeLabel(p.payment_mode))}</td>
                  <td class="text-muted">${e(p.reference_number || p.order_number || p.void_reason || '—')}</td>
                  <td class="text-right fw-700 ${p.is_voided ? 'text-muted' : 'text-success'} nowrap">${App.formatINR(p.amount_paise)}</td>
                  <td class="text-right">
                    ${p.is_voided ? '—' : `<button type="button" class="btn btn-sm btn-outline" data-void-pay="${p.id}" data-rcp="${e(p.receipt_number)}">Void</button>`}
                  </td>
                </tr>
              `).join('')}
            </tbody>
          </table>
        </div>
        ${PaginationHelpers.renderPaginationHtml(data.pagination)}
      `;
      wrap.querySelectorAll('[data-void-pay]').forEach((btn) => {
        btn.addEventListener('click', () => {
          App.openModal({
            title: `Void Receipt ${btn.dataset.rcp}`,
            bodyHtml: `
              <p class="text-muted" style="margin-bottom:12px;font-size:13.5px;">Voided receipts remain in history for transparency, but are excluded from outstanding balance totals.</p>
              <div class="form-group">
                <label class="form-label">Reason for voiding *</label>
                <input class="form-control" id="void-reason-input" placeholder="e.g. Duplicate entry or cheque bounced" required />
              </div>
            `,
            footerHtml: `
              <button type="button" class="btn btn-outline" data-modal-close>Cancel</button>
              <button type="button" class="btn btn-danger" id="confirm-void-btn">Void Payment</button>
            `,
            onOpen: (mr) => {
              mr.querySelector('#confirm-void-btn').addEventListener('click', async () => {
                const reason = mr.querySelector('#void-reason-input').value.trim();
                try {
                  const res = await App.api(`/api/admin/payments/${btn.dataset.voidPay}/void`, {
                    method: 'POST',
                    body: { reason },
                  });
                  App.toast(res.message);
                  App.closeModal();
                  fetchPayments();
                } catch (err) {
                  App.toast(err.message, 'error');
                }
              });
            },
          });
        });
      });
      PaginationHelpers.bindPagination(wrap, (p) => { page = p; fetchPayments(); });
    } catch (err) {
      wrap.innerHTML = `<div class="alert alert-error" style="margin:16px;">${Icons.alert}<span>${App.esc(err.message)}</span></div>`;
    }
  }

  container.querySelector('#pay-add-btn').addEventListener('click', () => openRecordPaymentModal(null, fetchPayments));
  let debounce = null;
  container.querySelector('#pay-search').addEventListener('input', (ev) => {
    clearTimeout(debounce);
    debounce = setTimeout(() => { search = ev.target.value.trim(); page = 1; fetchPayments(); }, 220);
  });
  container.querySelector('#pay-mode').addEventListener('change', (ev) => { mode = ev.target.value; page = 1; fetchPayments(); });
  container.querySelector('#pay-from').addEventListener('change', (ev) => { fromDate = ev.target.value; page = 1; fetchPayments(); });
  container.querySelector('#pay-to').addEventListener('change', (ev) => { toDate = ev.target.value; page = 1; fetchPayments(); });

  fetchPayments();
}

// -------------------- 6. REPORTS --------------------
async function loadAdminReports(container) {
  const { shops: shopOpts } = await App.api('/api/admin/shops/options').catch(() => ({ shops: [] }));
  const e = (v) => App.esc(v);

  container.innerHTML = `
    <div class="page-header no-print">
      <div>
        <h2>Business Summary &amp; Reports</h2>
        <p>Filter sales, collections, and outstanding balances by retail shop and date range.</p>
      </div>
      <div class="actions-row">
        <button type="button" class="btn btn-outline" id="rep-print">${Icons.print}<span>Print</span></button>
        <button type="button" class="btn btn-primary" id="rep-export">${Icons.download}<span>Export CSV</span></button>
      </div>
    </div>

    <div class="card no-print">
      <div class="filter-bar" style="border-bottom:none;">
        <select class="form-control" id="rep-shop" style="flex:1 1 220px;">
          <option value="all">All Retail Shops</option>
          ${shopOpts.map((s) => `<option value="${s.id}">${e(s.shop_name)} (${e(s.shop_code)})</option>`).join('')}
        </select>
        <input type="date" class="form-control" id="rep-from" title="From date" />
        <input type="date" class="form-control" id="rep-to" title="To date" />
        <button type="button" class="btn btn-primary" id="rep-apply">Apply Filter</button>
      </div>
    </div>

    <div id="rep-results"><div class="boot-screen" style="min-height:180px;"><div class="boot-spinner"></div></div></div>
  `;

  const getQs = () => {
    const qs = new URLSearchParams();
    const sh = container.querySelector('#rep-shop').value;
    const f = container.querySelector('#rep-from').value;
    const t = container.querySelector('#rep-to').value;
    if (sh && sh !== 'all') qs.set('shop_id', sh);
    if (f) qs.set('from', f);
    if (t) qs.set('to', t);
    return qs.toString();
  };

  async function fetchReport() {
    const wrap = container.querySelector('#rep-results');
    try {
      const data = await App.api(`/api/admin/reports?${getQs()}`);
      wrap.innerHTML = `
        <div class="stats-grid">
          <div class="stat-card"><span class="stat-label">Period Sales</span><div class="stat-value">${App.formatINR(data.totals.total_sales_paise)}</div><div class="stat-meta">${data.totals.orders_count} order(s)</div></div>
          <div class="stat-card"><span class="stat-label">Period Collected</span><div class="stat-value text-success">${App.formatINR(data.totals.total_collected_paise)}</div></div>
          <div class="stat-card"><span class="stat-label">Period Net (Sales &minus; Paid)</span><div class="stat-value">${App.formatINR(data.totals.period_net_paise)}</div></div>
          <div class="stat-card"><span class="stat-label">Current Outstanding</span><div class="stat-value text-danger">${App.formatINR(data.totals.current_outstanding_paise)}</div></div>
        </div>

        <div class="card">
          <div class="card-header"><h3>Shop-Wise Summary</h3></div>
          <div class="table-wrap">
            <table class="data-table">
              <thead><tr><th>Shop</th><th>Area</th><th class="text-right">Orders</th><th class="text-right">Sales</th><th class="text-right">Paid</th><th class="text-right">Outstanding</th></tr></thead>
              <tbody>
                ${data.shops.length === 0 ? '<tr><td colspan="6" class="text-center text-muted">No records found.</td></tr>' : data.shops.map((s) => `
                  <tr>
                    <td><div class="fw-600">${e(s.shop_name)}</div><div class="font-mono text-muted" style="font-size:12px;">${e(s.shop_code)}</div></td>
                    <td>${e(s.area)}</td>
                    <td class="text-right">${s.period_orders}</td>
                    <td class="text-right nowrap">${App.formatINR(s.period_sales_paise)}</td>
                    <td class="text-right text-success nowrap">${App.formatINR(s.period_paid_paise)}</td>
                    <td class="text-right fw-700 ${s.outstanding_paise > 0 ? 'text-danger' : 'text-success'} nowrap">${App.formatINR(s.outstanding_paise)}</td>
                  </tr>
                `).join('')}
              </tbody>
            </table>
          </div>
        </div>

        <div class="two-col-grid">
          <div class="card">
            <div class="card-header"><h3>Collections by Payment Mode</h3></div>
            <div class="table-wrap">
              <table class="data-table">
                <thead><tr><th>Mode</th><th class="text-right">Count</th><th class="text-right">Amount</th></tr></thead>
                <tbody>
                  ${data.payment_modes.length === 0 ? '<tr><td colspan="3" class="text-center text-muted">No payments in period.</td></tr>' : data.payment_modes.map((m) => `
                    <tr>
                      <td class="fw-600">${e(App.modeLabel(m.payment_mode))}</td>
                      <td class="text-right">${m.count}</td>
                      <td class="text-right fw-700 text-success">${App.formatINR(m.amount_paise)}</td>
                    </tr>
                  `).join('')}
                </tbody>
              </table>
            </div>
          </div>

          <div class="card">
            <div class="card-header"><h3>Top Selling Products</h3></div>
            <div class="table-wrap">
              <table class="data-table">
                <thead><tr><th>Product</th><th class="text-right">Qty</th><th class="text-right">Total</th></tr></thead>
                <tbody>
                  ${data.top_products.length === 0 ? '<tr><td colspan="3" class="text-center text-muted">No sales in period.</td></tr>' : data.top_products.map((p) => `
                    <tr>
                      <td><div class="fw-600">${e(p.name)}</div><div class="text-muted" style="font-size:12px;">${e(p.unit)}</div></td>
                      <td class="text-right">${p.qty_sold}</td>
                      <td class="text-right fw-700">${App.formatINR(p.total_paise)}</td>
                    </tr>
                  `).join('')}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      `;
    } catch (err) {
      wrap.innerHTML = `<div class="alert alert-error">${Icons.alert}<span>${App.esc(err.message)}</span></div>`;
    }
  }

  container.querySelector('#rep-apply').addEventListener('click', fetchReport);
  container.querySelector('#rep-print').addEventListener('click', () => window.print());
  container.querySelector('#rep-export').addEventListener('click', () => {
    window.location.href = `/api/admin/reports/export?${getQs()}`;
  });
  fetchReport();
}

// -------------------- 7. AUDIT LOG --------------------
async function loadAdminAudit(container) {
  let page = 1;
  let search = '';

  container.innerHTML = `
    <div class="page-header">
      <div>
        <h2>Audit Log</h2>
        <p>Permanent record of important admin actions, approvals, stock changes, orders, and payments.</p>
      </div>
    </div>
    <div class="card">
      <div class="filter-bar">
        <input type="search" class="form-control search-input" id="audit-search" placeholder="Search action, summary, or user…" />
      </div>
      <div id="audit-wrap"><div class="boot-screen" style="min-height:160px;"><div class="boot-spinner"></div></div></div>
    </div>
  `;

  async function fetchLogs() {
    const wrap = container.querySelector('#audit-wrap');
    const qs = new URLSearchParams({ page: String(page), limit: '40' });
    if (search) qs.set('q', search);
    try {
      const data = await App.api(`/api/admin/audit-logs?${qs}`);
      if (data.logs.length === 0) {
        wrap.innerHTML = `<div class="empty-state">${Icons.history}<h4>No audit records found</h4></div>`;
        return;
      }
      const e = (v) => App.esc(v);
      wrap.innerHTML = `
        <div class="table-wrap">
          <table class="data-table">
            <thead><tr><th>Time</th><th>Actor</th><th>Action</th><th>Summary</th></tr></thead>
            <tbody>
              ${data.logs.map((l) => `
                <tr>
                  <td class="nowrap text-muted" style="font-size:12.5px;">${App.formatDateTime(l.created_at)}</td>
                  <td><div class="fw-600">${e(l.actor_name || 'System')}</div><div class="text-muted" style="font-size:11.5px;">${e(l.actor_role || '')}</div></td>
                  <td><span class="font-mono badge badge-gray">${e(l.action)}</span></td>
                  <td>${e(l.summary)}</td>
                </tr>
              `).join('')}
            </tbody>
          </table>
        </div>
        ${PaginationHelpers.renderPaginationHtml(data.pagination)}
      `;
      PaginationHelpers.bindPagination(wrap, (p) => { page = p; fetchLogs(); });
    } catch (err) {
      wrap.innerHTML = `<div class="alert alert-error" style="margin:16px;">${Icons.alert}<span>${App.esc(err.message)}</span></div>`;
    }
  }

  let debounce = null;
  container.querySelector('#audit-search').addEventListener('input', (ev) => {
    clearTimeout(debounce);
    debounce = setTimeout(() => { search = ev.target.value.trim(); page = 1; fetchLogs(); }, 220);
  });
  fetchLogs();
}

// -------------------- 8. SETTINGS --------------------
async function loadAdminSettings(container) {
  try {
    const data = await App.api('/api/admin/settings');
    const s = data.settings;
    const e = (v) => App.esc(v);

    container.innerHTML = `
      <div class="page-header">
        <div>
          <h2>Agency Settings &amp; Security</h2>
          <p>Update contact details printed on invoices and manage your admin password.</p>
        </div>
      </div>

      <div class="two-col-grid">
        <div class="card">
          <div class="card-header"><h3>Agency Details</h3></div>
          <div class="card-body">
            <form id="agency-settings-form">
              <div class="form-group"><label class="form-label">Agency Name</label><input class="form-control" value="${e(s.agency_name)}" readonly /></div>
              <div class="form-group"><label class="form-label">Business Subtitle</label><input class="form-control" value="${e(s.agency_subtitle)}" readonly /></div>
              <div class="form-group"><label class="form-label">Location</label><input class="form-control" value="${e(s.agency_location)}" readonly /></div>
              <div class="form-group"><label class="form-label" for="set-phone">Agency Contact Mobile</label><input class="form-control" id="set-phone" name="agency_phone" value="${e(s.agency_phone)}" placeholder="10-digit mobile number" /></div>
              <div class="form-group"><label class="form-label" for="set-gst">Agency GST Number</label><input class="form-control" id="set-gst" name="agency_gst" value="${e(s.agency_gst)}" maxlength="15" placeholder="15-character GSTIN" style="text-transform:uppercase;" /></div>
              <button type="submit" class="btn btn-primary">Save Settings</button>
            </form>
          </div>
        </div>

        <div class="card">
          <div class="card-header"><h3>Change Admin Password</h3></div>
          <div class="card-body">
            <form id="admin-pw-form">
              <div class="form-group"><label class="form-label">Current Password</label><input class="form-control" name="current_password" type="password" required /></div>
              <div class="form-group"><label class="form-label">New Password (min. 8 chars)</label><input class="form-control" name="new_password" type="password" minlength="8" required /></div>
              <div class="form-group"><label class="form-label">Confirm New Password</label><input class="form-control" name="confirm_password" type="password" minlength="8" required /></div>
              <button type="submit" class="btn btn-outline">${Icons.lock}<span>Update Admin Password</span></button>
            </form>
          </div>
        </div>
      </div>
    `;

    container.querySelector('#agency-settings-form').addEventListener('submit', async (ev) => {
      ev.preventDefault();
      const f = ev.target;
      try {
        const res = await App.api('/api/admin/settings', {
          method: 'PUT',
          body: { agency_phone: f.agency_phone.value.trim(), agency_gst: f.agency_gst.value.trim().toUpperCase() },
        });
        App.state.agency.agency_phone = f.agency_phone.value.trim();
        App.toast(res.message);
      } catch (err) {
        App.toast(err.message, 'error');
      }
    });

    container.querySelector('#admin-pw-form').addEventListener('submit', async (ev) => {
      ev.preventDefault();
      const f = ev.target;
      try {
        const res = await App.api('/api/auth/change-password', {
          method: 'POST',
          body: {
            current_password: f.current_password.value,
            new_password: f.new_password.value,
            confirm_password: f.confirm_password.value,
          },
        });
        f.reset();
        App.toast(res.message);
      } catch (err) {
        App.toast(err.message, 'error');
      }
    });
  } catch (err) {
    container.innerHTML = `<div class="alert alert-error">${Icons.alert}<span>${App.esc(err.message)}</span></div>`;
  }
}
