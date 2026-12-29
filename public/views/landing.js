'use strict';

Views.renderLanding = function renderLanding(root) {
  const e = (v) => App.esc(v);
  const agency = App.state.agency || {};

  root.innerHTML = `
    ${App.demoBanner()}
    <div class="landing-page">
      <main class="landing-inner">
        <div class="landing-brand-mark">
          ${Icons.brand}
        </div>

        <div class="landing-location-pill">
          ${Icons.mapPin}
          <span>${e(agency.agency_location || 'Mahabubabad')}</span>
        </div>

        <h1 class="landing-title">${e(agency.agency_name || 'Saibaba')}</h1>
        <p class="landing-subtitle">${e(agency.agency_subtitle || 'Astral Adhesives Wholesale Agency')}</p>

        <p class="landing-desc">
          Dedicated wholesale ordering &amp; private dealer account portal for authorized retail shops across Mahabubabad and surrounding areas.
        </p>

        <div class="landing-cta-group">
          <button type="button" class="btn btn-amber btn-lg" id="btn-go-register">
            ${Icons.store}
            <span>Register Retail Shop</span>
          </button>
          <button type="button" class="btn btn-landing-secondary btn-lg" id="btn-go-login">
            ${Icons.lock}
            <span>Login</span>
          </button>
        </div>

        <section class="landing-features" aria-label="Portal highlights">
          <div class="landing-feature-card">
            <div class="landing-feature-icon">${Icons.shield}</div>
            <h3>Private Dealer Accounts</h3>
            <p>Each retail shop has its own protected login. Your orders, payments, and balances stay strictly private.</p>
          </div>
          <div class="landing-feature-card">
            <div class="landing-feature-icon">${Icons.box}</div>
            <h3>Live Rates &amp; Quick Orders</h3>
            <p>Browse wholesale Astral Adhesives products, check stock availability, and place orders directly from your phone.</p>
          </div>
          <div class="landing-feature-card">
            <div class="landing-feature-icon">${Icons.wallet}</div>
            <h3>Clear Payment Ledger</h3>
            <p>Track order status from Pending to Delivered, view payment receipts, and check your exact outstanding balance.</p>
          </div>
        </section>
      </main>

      <footer class="landing-footer">
        &copy; ${new Date().getFullYear()} ${e(agency.agency_name || 'Saibaba')} &middot; ${e(agency.agency_subtitle || 'Astral Adhesives Wholesale Agency')}, ${e(agency.agency_location || 'Mahabubabad')}
        ${agency.agency_phone ? ` &middot; Ph: ${e(agency.agency_phone)}` : ''}
      </footer>
    </div>
  `;

  root.querySelector('#btn-go-register').addEventListener('click', () => App.navigate('register'));
  root.querySelector('#btn-go-login').addEventListener('click', () => App.navigate('login'));
};
