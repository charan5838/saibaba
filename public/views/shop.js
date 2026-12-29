'use strict';

Views.renderShopShell = function renderShopShell(root) {
  const user = App.state.user;
  const shop = user?.shop || {};
  const section = App.state.shopSection || 'home';
  const e = (v) => App.esc(v);

  const navItems = [
    { id: 'home', label: 'My Summary', icon: Icons.dashboard },
    { id: 'products', label: 'Products & Order', icon: Icons.box },
    { id: 'orders', label: 'My Orders', icon: Icons.orders },
    { id: 'payments', label: 'Payments & Balance', icon: Icons.wallet },
    { id: 'profile', label: 'My Profile', icon: Icons.user },
  ];

  const titles = {
    home: 'Shop Summary',
    products: 'Products & Place Order',
    orders: 'My Orders',
    payments: 'Payments & Balance',
    profile: 'My Shop Profile',
  };

  root.innerHTML = `
    <div class="shell">
      <aside class="sidebar" id="shop-sidebar">
        <div class="sidebar-brand">
          ${Icons.brand}
          <div>
            <div class="sidebar-brand-title">${e(App.state.agency?.agency_name || 'Saibaba')}</div>
            <div class="sidebar-brand-sub">Retail Dealer Portal</div>
          </div>
        </div>
        <nav class="sidebar-nav">
          ${navItems.map((item) => `
            <button type="button" class="nav-item ${section === item.id ? 'active' : ''}" data-shop-nav="${item.id}">
              ${item.icon}<span>${e(item.label)}</span>
            </button>
          `).join('')}
        </nav>
        <div class="sidebar-footer">
          <div class="sidebar-user">
            <div class="sidebar-user-name">${e(shop.shop_name || user.display_name)}</div>
            <div class="sidebar-user-role font-mono">${e(shop.shop_code || '')} &middot; Retail Shop</div>
          </div>
          <button type="button" class="nav-item" id="shop-logout-btn">
            ${Icons.logout}<span>Logout</span>
          </button>
        </div>
      </aside>
      <div class="sidebar-backdrop hidden" id="shop-backdrop"></div>

      <div class="main-area">
        ${App.demoBanner()}
        <header class="topbar">
          <div class="topbar-left">
            <button type="button" class="btn btn-ghost btn-icon mobile-menu-btn" id="shop-menu-btn" aria-label="Open menu">
              ${Icons.menu}
            </button>
            <h1 class="topbar-title">${e(titles[section] || 'Shop Portal')}</h1>
          </div>
          <div class="topbar-right">
            <span class="badge badge-active hide-xs">${Icons.shield.replace('svg ', 'svg width="13" height="13" ')} Private Account</span>
            <button type="button" class="btn btn-sm btn-accent" id="shop-quick-order">
              ${Icons.cart}<span>Order</span>
            </button>
          </div>
        </header>

        <main class="page-content" id="shop-content">
          <div class="boot-screen" style="min-height:240px;"><div class="boot-spinner"></div><p>Loading…</p></div>
        </main>
      </div>
    </div>
  `;

  const sidebar = root.querySelector('#shop-sidebar');
  const backdrop = root.querySelector('#shop-backdrop');
  const closeMenu = () => {
    sidebar.classList.remove('open');
    backdrop.classList.add('hidden');
  };

  root.querySelector('#shop-menu-btn').addEventListener('click', () => {
    sidebar.classList.add('open');
    backdrop.classList.remove('hidden');
  });
  backdrop.addEventListener('click', closeMenu);
  root.querySelector('#shop-logout-btn').addEventListener('click', () => App.logout());
  root.querySelector('#shop-quick-order').addEventListener('click', () => {
    App.state.shopSection = 'products';
    App.render();
  });

  root.querySelectorAll('[data-shop-nav]').forEach((btn) => {
    btn.addEventListener('click', () => {
      closeMenu();
      App.state.shopSection = btn.dataset.shopNav;
      App.render();
    });
  });

  const content = root.querySelector('#shop-content');
  if (section === 'home') loadShopHome(content);
  else if (section === 'products') loadShopProducts(content);
  else if (section === 'orders') loadShopOrders(content);
  else if (section === 'payments') loadShopPayments(content);
  else if (section === 'profile') loadShopProfile(content);
};

async function loadShopHome(container) {
  try {
    const data = await App.api('/api/shop/dashboard');
    const s = data.summary;
    const e = (v) => App.esc(v);

    const creditWarning = s.credit_limit_paise > 0 && s.outstanding_paise > s.credit_limit_paise
      ? `<div class="alert alert-warning">${Icons.alert}<span>Your current balance (${App.formatINR(s.outstanding_paise)}) is above your credit limit of ${App.formatINR(s.credit_limit_paise)}. Please contact Saibaba agency for payment clearance.</span></div>`
      : '';

    container.innerHTML = `
      <div class="page-header">
        <div>
          <h2>Welcome, ${e(s.shop_name)}</h2>
          <p>${e(s.area)}, ${e(s.city)} &middot; Shop ID: <span class="font-mono">${e(s.shop_code)}</span></p>
        </div>
        <button type="button" class="btn btn-primary" id="home-place-order">
          ${Icons.cart}<span>Browse Products &amp; Order</span>
        </button>
      </div>

      ${creditWarning}

      <div class="stats-grid">
        <div class="stat-card">
          <div class="stat-top">
            <span class="stat-label">Outstanding Balance</span>
            <div class="stat-icon" style="background:var(--red-100);color:var(--red-600);">${Icons.wallet}</div>
          </div>
          <div class="stat-value ${s.outstanding_paise > 0 ? 'text-danger' : 'text-success'}">${App.formatINR(s.outstanding_paise)}</div>
          <div class="stat-meta">${s.credit_limit_paise > 0 ? `Credit limit: ${App.formatINR(s.credit_limit_paise)}` : 'Total payable to Saibaba'}</div>
        </div>

        <div class="stat-card">
          <div class="stat-top">
            <span class="stat-label">Total Orders Value</span>
            <div class="stat-icon" style="background:var(--blue-100);color:var(--blue-700);">${Icons.orders}</div>
          </div>
          <div class="stat-value">${App.formatINR(s.total_billed_paise)}</div>
          <div class="stat-meta">${s.order_count} active/completed orders</div>
        </div>

        <div class="stat-card">
          <div class="stat-top">
            <span class="stat-label">Total Paid</span>
            <div class="stat-icon" style="background:var(--green-100);color:var(--green-700);">${Icons.check}</div>
          </div>
          <div class="stat-value text-success">${App.formatINR(s.total_paid_paise)}</div>
          <div class="stat-meta">Recorded receipts</div>
        </div>

        <div class="stat-card">
          <div class="stat-top">
            <span class="stat-label">Pending Orders</span>
            <div class="stat-icon" style="background:var(--amber-100);color:var(--amber-600);">${Icons.clock}</div>
          </div>
          <div class="stat-value">${s.status_counts.pending || 0}</div>
          <div class="stat-meta">${s.status_counts.dispatched || 0} dispatched &middot; ${s.status_counts.delivered || 0} delivered</div>
        </div>
      </div>

      <div class="two-col-grid">
        <div class="card">
          <div class="card-header">
            <h3>Recent Orders</h3>
            <button type="button" class="btn btn-sm btn-ghost" id="home-all-orders">View all</button>
          </div>
          ${data.recent_orders.length === 0 ? `
            <div class="empty-state">${Icons.orders}<h4>No orders yet</h4><p>Browse the catalog to place your first wholesale order.</p></div>
          ` : `
            <div class="table-wrap">
              <table class="data-table">
                <thead><tr><th>Order</th><th>Date</th><th>Status</th><th class="text-right">Total</th></tr></thead>
                <tbody>
                  ${data.recent_orders.map((o) => `
                    <tr data-view-shop-order="${o.id}" style="cursor:pointer;">
                      <td class="font-mono fw-600">${e(o.order_number)}</td>
                      <td class="nowrap text-muted">${App.formatDate(o.created_at)}</td>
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
            <h3>Recent Payments</h3>
            <button type="button" class="btn btn-sm btn-ghost" id="home-all-payments">View all</button>
          </div>
          ${data.recent_payments.length === 0 ? `
            <div class="empty-state">${Icons.wallet}<h4>No payments recorded</h4><p>Payments recorded by Saibaba agency will appear here.</p></div>
          ` : `
            <div class="table-wrap">
              <table class="data-table">
                <thead><tr><th>Receipt</th><th>Date</th><th>Mode</th><th class="text-right">Amount</th></tr></thead>
                <tbody>
                  ${data.recent_payments.map((p) => `
                    <tr>
                      <td class="font-mono fw-600">${e(p.receipt_number)}</td>
                      <td class="nowrap text-muted">${App.formatDate(p.payment_date)}</td>
                      <td>${e(App.modeLabel(p.payment_mode))}</td>
                      <td class="text-right fw-700 text-success nowrap">${App.formatINR(p.amount_paise)}</td>
                    </tr>
                  `).join('')}
                </tbody>
              </table>
            </div>
          `}
        </div>
      </div>

      ${data.agency?.agency_phone ? `
        <div class="alert alert-info">
          ${Icons.phone}
          <span>Need help with an order or payment? Call <strong>${e(data.agency.agency_name)}</strong> at <a href="tel:${e(data.agency.agency_phone)}" class="fw-700">${e(data.agency.agency_phone)}</a></span>
        </div>
      ` : ''}
    `;

    container.querySelector('#home-place-order').addEventListener('click', () => {
      App.state.shopSection = 'products';
      App.render();
    });
    container.querySelector('#home-all-orders').addEventListener('click', () => {
      App.state.shopSection = 'orders';
      App.render();
    });
    container.querySelector('#home-all-payments').addEventListener('click', () => {
      App.state.shopSection = 'payments';
      App.render();
    });
    container.querySelectorAll('[data-view-shop-order]').forEach((row) => {
      row.addEventListener('click', () => openShopOrderModal(Number(row.dataset.viewShopOrder)));
    });
  } catch (err) {
    container.innerHTML = `<div class="alert alert-error">${Icons.alert}<span>${App.esc(err.message)}</span></div>`;
  }
}

async function loadShopProducts(container) {
  let products = [];
  let categories = [];
  let search = '';
  let category = 'all';

  container.innerHTML = `
    <div class="page-header">
      <div>
        <h2>Astral Adhesives Catalog</h2>
        <p>Prices shown exclude GST unless specified. GST is calculated automatically at checkout.</p>
      </div>
    </div>

    <div class="card" style="margin-bottom:16px;">
      <div class="filter-bar" style="border-bottom:none;">
        <input type="search" class="form-control search-input" id="prod-search" placeholder="Search product name, SKU, or size…" />
        <select class="form-control" id="prod-category">
          <option value="all">All Categories</option>
        </select>
      </div>
    </div>

    <div id="prod-grid-wrap"><div class="boot-screen" style="min-height:160px;"><div class="boot-spinner"></div></div></div>
    <div id="cart-bar-wrap"></div>
  `;

  const gridWrap = container.querySelector('#prod-grid-wrap');
  const cartWrap = container.querySelector('#cart-bar-wrap');
  const catSelect = container.querySelector('#prod-category');
  const searchInput = container.querySelector('#prod-search');

  function updateCartBar() {
    const entries = Object.values(App.state.cart).filter((x) => x.qty > 0);
    if (entries.length === 0) {
      cartWrap.innerHTML = '';
      return;
    }
    let totalItems = 0;
    let estTotalPaise = 0;
    for (const { product, qty } of entries) {
      totalItems += qty;
      const sub = product.wholesale_price_paise * qty;
      const gst = Math.round((sub * Number(product.gst_percent || 0)) / 100);
      estTotalPaise += sub + gst;
    }

    cartWrap.innerHTML = `
      <div class="cart-bar">
        <div>
          <div style="font-size:13px;color:#93c5fd;font-weight:600;">${entries.length} product(s) &middot; ${totalItems} unit(s)</div>
          <div style="font-size:19px;font-weight:800;">Est. Total: ${App.formatINR(estTotalPaise)} <span style="font-size:12px;font-weight:400;color:#cbd5e1;">(incl. GST)</span></div>
        </div>
        <div class="actions-row">
          <button type="button" class="btn btn-sm btn-landing-secondary" id="clear-cart-btn">Clear</button>
          <button type="button" class="btn btn-amber" id="review-order-btn">
            ${Icons.cart}<span>Review &amp; Place Order</span>
          </button>
        </div>
      </div>
    `;
    cartWrap.querySelector('#clear-cart-btn').addEventListener('click', () => {
      App.state.cart = {};
      renderProducts();
      updateCartBar();
    });
    cartWrap.querySelector('#review-order-btn').addEventListener('click', () => openCartCheckoutModal(() => {
      loadShopProducts(container);
    }));
  }

  function renderProducts() {
    const e = (v) => App.esc(v);
    if (products.length === 0) {
      gridWrap.innerHTML = `<div class="card"><div class="empty-state">${Icons.box}<h4>No products found</h4><p>Try a different search or category filter.</p></div></div>`;
      return;
    }
    gridWrap.innerHTML = `
      <div class="product-grid">
        ${products.map((p) => {
          const cartQty = App.state.cart[p.id]?.qty || 0;
          const outOfStock = p.stock_qty <= 0;
          return `
            <div class="product-card">
              <div class="product-img-wrap">
                ${p.image_url
                  ? `<img src="${e(p.image_url)}" alt="${e(p.name)}" loading="lazy" />`
                  : Icons.box}
              </div>
              <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;">
                <span class="product-cat">${e(p.category)}</span>
                ${p.is_demo ? '<span class="badge badge-demo">DEMO</span>' : ''}
              </div>
              <div class="product-name">${e(p.name)}</div>
              <div class="product-unit">${e(p.unit)} &middot; SKU: <span class="font-mono">${e(p.sku)}</span></div>
              ${p.description ? `<p style="font-size:12.5px;color:var(--slate-500);line-height:1.4;">${e(p.description)}</p>` : ''}
              <div class="product-price-row">
                <span class="product-price">${App.formatINR(p.wholesale_price_paise)}</span>
                ${p.mrp_paise > p.wholesale_price_paise ? `<span class="product-mrp">MRP ${App.formatINR(p.mrp_paise)}</span>` : ''}
              </div>
              <div style="font-size:12px;color:var(--slate-500);">
                GST ${p.gst_percent}% &middot;
                ${outOfStock
                  ? '<span class="text-danger fw-700">Out of stock</span>'
                  : `<span class="text-success fw-600">In stock (${p.stock_qty})</span>`}
              </div>
              <div style="margin-top:auto;padding-top:8px;display:flex;align-items:center;justify-content:space-between;">
                ${outOfStock ? `
                  <button type="button" class="btn btn-sm btn-outline btn-block" disabled>Currently Unavailable</button>
                ` : cartQty > 0 ? `
                  <div class="qty-control">
                    <button type="button" data-qty-dec="${p.id}" aria-label="Decrease quantity">&minus;</button>
                    <input type="number" min="0" max="${p.stock_qty}" value="${cartQty}" data-qty-input="${p.id}" aria-label="Quantity" />
                    <button type="button" data-qty-inc="${p.id}" aria-label="Increase quantity">+</button>
                  </div>
                  <span class="fw-700 text-muted" style="font-size:13px;">Added</span>
                ` : `
                  <button type="button" class="btn btn-sm btn-primary btn-block" data-add-prod="${p.id}">
                    ${Icons.plus}<span>Add to Order</span>
                  </button>
                `}
              </div>
            </div>
          `;
        }).join('')}
      </div>
    `;

    const setQty = (prodId, newQty) => {
      const prod = products.find((x) => x.id === prodId);
      if (!prod) return;
      const clamped = Math.max(0, Math.min(prod.stock_qty, Math.floor(Number(newQty) || 0)));
      if (clamped === 0) delete App.state.cart[prodId];
      else App.state.cart[prodId] = { product: prod, qty: clamped };
      renderProducts();
      updateCartBar();
    };

    gridWrap.querySelectorAll('[data-add-prod]').forEach((btn) => {
      btn.addEventListener('click', () => setQty(Number(btn.dataset.addProd), 1));
    });
    gridWrap.querySelectorAll('[data-qty-inc]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = Number(btn.dataset.qtyInc);
        setQty(id, (App.state.cart[id]?.qty || 0) + 1);
      });
    });
    gridWrap.querySelectorAll('[data-qty-dec]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = Number(btn.dataset.qtyDec);
        setQty(id, (App.state.cart[id]?.qty || 0) - 1);
      });
    });
    gridWrap.querySelectorAll('[data-qty-input]').forEach((inp) => {
      inp.addEventListener('change', () => setQty(Number(inp.dataset.qtyInput), inp.value));
    });
  }

  async function fetchList() {
    const qs = new URLSearchParams();
    if (search) qs.set('q', search);
    if (category && category !== 'all') qs.set('category', category);
    try {
      const data = await App.api(`/api/shop/products?${qs}`);
      products = data.products;
      if (categories.length === 0) {
        categories = data.categories;
        catSelect.innerHTML = `<option value="all">All Categories</option>` +
          categories.map((c) => `<option value="${App.esc(c)}">${App.esc(c)}</option>`).join('');
      }
      renderProducts();
      updateCartBar();
    } catch (err) {
      gridWrap.innerHTML = `<div class="alert alert-error">${Icons.alert}<span>${App.esc(err.message)}</span></div>`;
    }
  }

  let debounce = null;
  searchInput.addEventListener('input', () => {
    clearTimeout(debounce);
    debounce = setTimeout(() => {
      search = searchInput.value.trim();
      fetchList();
    }, 220);
  });
  catSelect.addEventListener('change', () => {
    category = catSelect.value;
    fetchList();
  });

  fetchList();
}

function openCartCheckoutModal(onPlaced) {
  const entries = Object.values(App.state.cart).filter((x) => x.qty > 0);
  if (entries.length === 0) return;

  let subtotalPaise = 0;
  let gstPaise = 0;
  const rows = entries.map(({ product, qty }) => {
    const sub = product.wholesale_price_paise * qty;
    const gst = Math.round((sub * Number(product.gst_percent || 0)) / 100);
    subtotalPaise += sub;
    gstPaise += gst;
    return `
      <tr>
        <td>
          <div class="fw-600">${App.esc(product.name)}</div>
          <div class="text-muted" style="font-size:12px;">${App.esc(product.unit)} &middot; GST ${product.gst_percent}%</div>
        </td>
        <td class="text-right">${qty}</td>
        <td class="text-right">${App.formatINR(product.wholesale_price_paise)}</td>
        <td class="text-right fw-700">${App.formatINR(sub + gst)}</td>
      </tr>
    `;
  }).join('');

  const grandTotal = subtotalPaise + gstPaise;

  App.openModal({
    title: 'Review & Place Order',
    large: true,
    bodyHtml: `
      <div class="table-wrap" style="border:1px solid var(--slate-200);border-radius:10px;margin-bottom:14px;">
        <table class="data-table">
          <thead><tr><th>Product</th><th class="text-right">Qty</th><th class="text-right">Rate</th><th class="text-right">Total (incl. GST)</th></tr></thead>
          <tbody>${rows}</tbody>
        </table>
      </div>
      <div style="max-width:290px;margin-left:auto;margin-bottom:16px;font-size:14.5px;">
        <div style="display:flex;justify-content:space-between;padding:4px 0;"><span class="text-muted">Subtotal</span><span>${App.formatINR(subtotalPaise)}</span></div>
        <div style="display:flex;justify-content:space-between;padding:4px 0;"><span class="text-muted">GST</span><span>${App.formatINR(gstPaise)}</span></div>
        <div style="display:flex;justify-content:space-between;padding:8px 0 2px;border-top:2px solid var(--slate-200);font-size:17px;font-weight:800;color:var(--navy-950);">
          <span>Grand Total</span><span>${App.formatINR(grandTotal)}</span>
        </div>
      </div>
      <div class="form-group">
        <label class="form-label" for="checkout-notes">Order Notes <span class="optional">(Optional)</span></label>
        <textarea class="form-control" id="checkout-notes" placeholder="Delivery timing or special instructions…" maxlength="400"></textarea>
      </div>
    `,
    footerHtml: `
      <button type="button" class="btn btn-outline" data-modal-close>Keep Editing</button>
      <button type="button" class="btn btn-primary" id="confirm-place-order">${Icons.check}<span>Confirm Order</span></button>
    `,
    onOpen: (root) => {
      const btn = root.querySelector('#confirm-place-order');
      btn.addEventListener('click', async () => {
        btn.disabled = true;
        btn.innerHTML = '<span>Placing order…</span>';
        try {
          const items = entries.map(({ product, qty }) => ({ product_id: product.id, quantity: qty }));
          const customerNotes = root.querySelector('#checkout-notes').value.trim();
          const data = await App.api('/api/shop/orders', {
            method: 'POST',
            body: { items, customer_notes: customerNotes },
          });
          App.state.cart = {};
          App.closeModal();
          App.toast(data.message);
          App.state.shopSection = 'orders';
          App.render();
          if (onPlaced) onPlaced();
        } catch (err) {
          App.toast(err.message, 'error');
          btn.disabled = false;
          btn.innerHTML = `${Icons.check}<span>Confirm Order</span>`;
        }
      });
    },
  });
}

async function loadShopOrders(container) {
  let page = 1;
  let statusFilter = '';

  container.innerHTML = `
    <div class="page-header">
      <div>
        <h2>My Orders</h2>
        <p>Only orders belonging to your shop are visible here.</p>
      </div>
      <button type="button" class="btn btn-primary" id="orders-new-btn">${Icons.plus}<span>New Order</span></button>
    </div>
    <div class="card">
      <div class="filter-bar">
        <select class="form-control" id="shop-order-status">
          <option value="">All Statuses</option>
          <option value="pending">Pending</option>
          <option value="confirmed">Confirmed</option>
          <option value="dispatched">Dispatched</option>
          <option value="delivered">Delivered</option>
          <option value="cancelled">Cancelled</option>
        </select>
      </div>
      <div id="shop-orders-body"><div class="boot-screen" style="min-height:160px;"><div class="boot-spinner"></div></div></div>
    </div>
  `;

  container.querySelector('#orders-new-btn').addEventListener('click', () => {
    App.state.shopSection = 'products';
    App.render();
  });
  container.querySelector('#shop-order-status').addEventListener('change', (e) => {
    statusFilter = e.target.value;
    page = 1;
    fetchOrders();
  });

  async function fetchOrders() {
    const body = container.querySelector('#shop-orders-body');
    const qs = new URLSearchParams({ page: String(page), limit: '20' });
    if (statusFilter) qs.set('status', statusFilter);
    try {
      const data = await App.api(`/api/shop/orders?${qs}`);
      if (data.orders.length === 0) {
        body.innerHTML = `<div class="empty-state">${Icons.orders}<h4>No orders found</h4><p>Place an order from the product catalog.</p></div>`;
        return;
      }
      body.innerHTML = `
        <div class="table-wrap">
          <table class="data-table">
            <thead>
              <tr><th>Order #</th><th>Date</th><th>Items</th><th>Status</th><th class="text-right">Total</th><th class="text-right">Action</th></tr>
            </thead>
            <tbody>
              ${data.orders.map((o) => `
                <tr>
                  <td class="font-mono fw-700">${App.esc(o.order_number)} ${o.is_demo ? '<span class="badge badge-demo">DEMO</span>' : ''}</td>
                  <td class="nowrap text-muted">${App.formatDate(o.created_at)}</td>
                  <td>${o.item_count} item(s)</td>
                  <td>${App.statusBadge(o.status)}</td>
                  <td class="text-right fw-700 nowrap">${App.formatINR(o.total_paise)}</td>
                  <td class="text-right">
                    <button type="button" class="btn btn-sm btn-outline" data-open-order="${o.id}">View Details</button>
                  </td>
                </tr>
              `).join('')}
            </tbody>
          </table>
        </div>
        ${renderPaginationHtml(data.pagination)}
      `;
      body.querySelectorAll('[data-open-order]').forEach((btn) => {
        btn.addEventListener('click', () => openShopOrderModal(Number(btn.dataset.openOrder)));
      });
      bindPagination(body, (p) => { page = p; fetchOrders(); });
    } catch (err) {
      body.innerHTML = `<div class="alert alert-error" style="margin:16px;">${Icons.alert}<span>${App.esc(err.message)}</span></div>`;
    }
  }
  fetchOrders();
}

async function openShopOrderModal(orderId) {
  try {
    const data = await App.api(`/api/shop/orders/${orderId}`);
    const steps = ['pending', 'confirmed', 'dispatched', 'delivered'];
    const currentIdx = steps.indexOf(data.order.status);
    const timelineHtml = data.order.status === 'cancelled'
      ? `<div class="alert alert-error">${Icons.alert}<span>This order was cancelled. Stock was restored and it is excluded from your balance.</span></div>`
      : `<div class="timeline no-print">${steps.map((st, idx) => `
          <div class="timeline-step ${idx < currentIdx ? 'done' : (idx === currentIdx ? 'current' : '')}">
            <div class="timeline-dot">${idx < currentIdx ? '&#10003;' : idx + 1}</div>
            <span class="timeline-label">${st.charAt(0).toUpperCase() + st.slice(1)}</span>
          </div>
        `).join('')}</div>`;

    App.openModal({
      title: `Order ${data.order.order_number}`,
      large: true,
      bodyHtml: timelineHtml + App.renderInvoiceHtml(data.order, data.items, data.payments, data.agency),
      footerHtml: `
        <button type="button" class="btn btn-outline" data-modal-close>Close</button>
        <button type="button" class="btn btn-primary" id="print-shop-order">${Icons.print}<span>Print Receipt</span></button>
      `,
      onOpen: (root) => {
        root.querySelector('#print-shop-order').addEventListener('click', () => window.print());
      },
    });
  } catch (err) {
    App.toast(err.message, 'error');
  }
}

async function loadShopPayments(container) {
  let page = 1;
  container.innerHTML = `
    <div class="page-header">
      <div>
        <h2>Payments &amp; Outstanding Balance</h2>
        <p>Your private payment history and live balance with Saibaba agency.</p>
      </div>
    </div>
    <div id="shop-pay-wrap"><div class="boot-screen" style="min-height:180px;"><div class="boot-spinner"></div></div></div>
  `;

  async function fetchPayments() {
    const wrap = container.querySelector('#shop-pay-wrap');
    try {
      const data = await App.api(`/api/shop/payments?page=${page}&limit=25`);
      const b = data.balance;
      wrap.innerHTML = `
        <div class="stats-grid">
          <div class="stat-card">
            <span class="stat-label">Opening Balance</span>
            <div class="stat-value">${App.formatINR(b.opening_balance_paise)}</div>
          </div>
          <div class="stat-card">
            <span class="stat-label">Total Orders Billed</span>
            <div class="stat-value">${App.formatINR(b.total_billed_paise)}</div>
          </div>
          <div class="stat-card">
            <span class="stat-label">Total Payments Made</span>
            <div class="stat-value text-success">${App.formatINR(b.total_paid_paise)}</div>
          </div>
          <div class="stat-card">
            <span class="stat-label">Outstanding Balance</span>
            <div class="stat-value ${b.outstanding_paise > 0 ? 'text-danger' : 'text-success'}">${App.formatINR(b.outstanding_paise)}</div>
          </div>
        </div>

        <div class="card">
          <div class="card-header"><h3>Payment Receipts</h3></div>
          ${data.payments.length === 0 ? `
            <div class="empty-state">${Icons.wallet}<h4>No payments recorded yet</h4><p>Payments you make to Saibaba agency will be listed here.</p></div>
          ` : `
            <div class="table-wrap">
              <table class="data-table">
                <thead><tr><th>Receipt #</th><th>Date</th><th>Mode</th><th>Reference / Order</th><th class="text-right">Amount</th></tr></thead>
                <tbody>
                  ${data.payments.map((p) => `
                    <tr>
                      <td class="font-mono fw-700">${App.esc(p.receipt_number)} ${p.is_demo ? '<span class="badge badge-demo">DEMO</span>' : ''}</td>
                      <td class="nowrap">${App.formatDate(p.payment_date)}</td>
                      <td>${App.esc(App.modeLabel(p.payment_mode))}</td>
                      <td class="text-muted">${App.esc(p.reference_number || p.order_number || p.notes || '—')}</td>
                      <td class="text-right fw-700 text-success nowrap">${App.formatINR(p.amount_paise)}</td>
                    </tr>
                  `).join('')}
                </tbody>
              </table>
            </div>
            ${renderPaginationHtml(data.pagination)}
          `}
        </div>
      `;
      bindPagination(wrap, (p) => { page = p; fetchPayments(); });
    } catch (err) {
      wrap.innerHTML = `<div class="alert alert-error">${Icons.alert}<span>${App.esc(err.message)}</span></div>`;
    }
  }
  fetchPayments();
}

async function loadShopProfile(container) {
  try {
    const data = await App.api('/api/shop/profile');
    const p = data.profile;
    const e = (v) => App.esc(v);

    container.innerHTML = `
      <div class="page-header">
        <div>
          <h2>My Shop Profile</h2>
          <p>Update your contact details below. Contact Saibaba agency to change your Shop Name or registered Mobile Number.</p>
        </div>
      </div>

      <div class="two-col-grid">
        <div class="card">
          <div class="card-header">
            <h3>Shop Details</h3>
            ${App.statusBadge(p.status)}
          </div>
          <div class="card-body">
            <form id="shop-profile-form">
              <div class="form-group">
                <label class="form-label">Shop Code</label>
                <input class="form-control font-mono" value="${e(p.shop_code)}" readonly />
              </div>
              <div class="form-group">
                <label class="form-label">Shop Name <span class="optional">(Admin managed)</span></label>
                <input class="form-control" value="${e(p.shop_name)}" readonly />
              </div>
              <div class="form-group">
                <label class="form-label">Mobile Number <span class="optional">(Login ID — Admin managed)</span></label>
                <input class="form-control" value="${e(p.mobile)}" readonly />
              </div>
              <div class="form-group">
                <label class="form-label" for="prof-owner">Owner / Contact Person *</label>
                <input class="form-control" id="prof-owner" name="owner_name" value="${e(p.owner_name)}" required />
              </div>
              <div class="form-group">
                <label class="form-label" for="prof-area">Area / Locality *</label>
                <input class="form-control" id="prof-area" name="area" value="${e(p.area)}" required />
              </div>
              <div class="form-group">
                <label class="form-label" for="prof-address">Shop Address *</label>
                <textarea class="form-control" id="prof-address" name="address" required>${e(p.address)}</textarea>
              </div>
              <div class="form-group">
                <label class="form-label" for="prof-email">Email <span class="optional">(Optional)</span></label>
                <input class="form-control" id="prof-email" name="email" type="email" value="${e(p.email || '')}" />
              </div>
              <div class="form-group">
                <label class="form-label" for="prof-gst">GST Number <span class="optional">(Optional)</span></label>
                <input class="form-control" id="prof-gst" name="gst_number" maxlength="15" value="${e(p.gst_number || '')}" style="text-transform:uppercase;" />
              </div>
              <button type="submit" class="btn btn-primary" id="save-prof-btn">Save Profile Changes</button>
            </form>
          </div>
        </div>

        <div class="card">
          <div class="card-header"><h3>Change Password</h3></div>
          <div class="card-body">
            <form id="shop-pw-form">
              <div class="form-group">
                <label class="form-label" for="pw-cur">Current Password</label>
                <input class="form-control" id="pw-cur" name="current_password" type="password" required autocomplete="current-password" />
              </div>
              <div class="form-group">
                <label class="form-label" for="pw-new">New Password</label>
                <input class="form-control" id="pw-new" name="new_password" type="password" minlength="8" required autocomplete="new-password" placeholder="Minimum 8 characters" />
              </div>
              <div class="form-group">
                <label class="form-label" for="pw-conf">Confirm New Password</label>
                <input class="form-control" id="pw-conf" name="confirm_password" type="password" minlength="8" required autocomplete="new-password" />
              </div>
              <button type="submit" class="btn btn-outline" id="save-pw-btn">${Icons.lock}<span>Update Password</span></button>
            </form>
          </div>
        </div>
      </div>
    `;

    container.querySelector('#shop-profile-form').addEventListener('submit', async (ev) => {
      ev.preventDefault();
      const btn = container.querySelector('#save-prof-btn');
      btn.disabled = true;
      try {
        const f = ev.target;
        const res = await App.api('/api/shop/profile', {
          method: 'PUT',
          body: {
            owner_name: f.owner_name.value.trim(),
            area: f.area.value.trim(),
            address: f.address.value.trim(),
            email: f.email.value.trim(),
            gst_number: f.gst_number.value.trim().toUpperCase(),
          },
        });
        App.toast(res.message);
      } catch (err) {
        App.toast(err.message, 'error');
      } finally {
        btn.disabled = false;
      }
    });

    container.querySelector('#shop-pw-form').addEventListener('submit', async (ev) => {
      ev.preventDefault();
      const btn = container.querySelector('#save-pw-btn');
      btn.disabled = true;
      try {
        const f = ev.target;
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
      } finally {
        btn.disabled = false;
      }
    });
  } catch (err) {
    container.innerHTML = `<div class="alert alert-error">${Icons.alert}<span>${App.esc(err.message)}</span></div>`;
  }
}

// Shared pagination helpers (also used by admin.js)
function renderPaginationHtml(pg) {
  if (!pg || pg.total <= pg.limit) {
    return pg ? `<div class="pagination"><span>Showing ${pg.total} record(s)</span></div>` : '';
  }
  const start = (pg.page - 1) * pg.limit + 1;
  const end = Math.min(pg.total, pg.page * pg.limit);
  return `
    <div class="pagination">
      <span>Showing ${start}–${end} of ${pg.total}</span>
      <div class="actions-row">
        <button type="button" class="btn btn-sm btn-outline" data-page="${pg.page - 1}" ${pg.page <= 1 ? 'disabled' : ''}>Prev</button>
        <span class="fw-600" style="padding:0 6px;">Page ${pg.page} / ${pg.pages}</span>
        <button type="button" class="btn btn-sm btn-outline" data-page="${pg.page + 1}" ${pg.page >= pg.pages ? 'disabled' : ''}>Next</button>
      </div>
    </div>
  `;
}

function bindPagination(root, onPage) {
  root.querySelectorAll('[data-page]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const p = Number(btn.dataset.page);
      if (p > 0) onPage(p);
    });
  });
}

window.PaginationHelpers = { renderPaginationHtml, bindPagination };
