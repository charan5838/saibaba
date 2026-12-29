'use strict';

function authHeaderHtml() {
  const e = (v) => App.esc(v);
  const agency = App.state.agency || {};
  return `
    ${App.demoBanner()}
    <header class="auth-header">
      <a href="#home" class="auth-brand-link" id="auth-home-link">
        ${Icons.brand}
        <span class="auth-brand-text">
          <span>${e(agency.agency_name || 'Saibaba')}</span>
          <small>${e(agency.agency_subtitle || 'Astral Adhesives Wholesale Agency')} &middot; ${e(agency.agency_location || 'Mahabubabad')}</small>
        </span>
      </a>
      <button type="button" class="btn btn-sm btn-landing-secondary" id="auth-back-home">Home</button>
    </header>
  `;
}

function bindAuthHeader(root) {
  root.querySelector('#auth-home-link')?.addEventListener('click', (e) => {
    e.preventDefault();
    App.navigate('landing');
  });
  root.querySelector('#auth-back-home')?.addEventListener('click', () => App.navigate('landing'));
}

Views.renderLogin = function renderLogin(root) {
  root.innerHTML = `
    <div class="auth-page">
      ${authHeaderHtml()}
      <main class="auth-container">
        <div class="auth-card">
          <h1>Login</h1>
          <p class="auth-sub">Sign in with your registered mobile number (or email) and password.</p>

          <div id="login-error" class="alert alert-error hidden"></div>

          <form id="login-form" novalidate>
            <div class="form-group">
              <label class="form-label" for="login-identifier">Mobile Number or Email</label>
              <input class="form-control" type="text" id="login-identifier" name="identifier" placeholder="e.g. 9876543210" autocomplete="username" required />
            </div>

            <div class="form-group">
              <label class="form-label" for="login-password">Password</label>
              <input class="form-control" type="password" id="login-password" name="password" placeholder="Enter your password" autocomplete="current-password" required />
            </div>

            <button type="submit" class="btn btn-primary btn-lg btn-block" id="login-submit" style="margin-top:8px;">
              ${Icons.lock}
              <span>Sign In</span>
            </button>
          </form>

          <div class="auth-switch">
            New retail shop?
            <a href="#register" id="go-register-link" class="fw-700">Register Retail Shop</a>
          </div>
        </div>
      </main>
    </div>
  `;

  bindAuthHeader(root);
  root.querySelector('#go-register-link').addEventListener('click', (e) => {
    e.preventDefault();
    App.navigate('register');
  });

  const form = root.querySelector('#login-form');
  const errBox = root.querySelector('#login-error');
  const submitBtn = root.querySelector('#login-submit');

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    errBox.classList.add('hidden');
    const identifier = form.identifier.value.trim();
    const password = form.password.value;
    if (!identifier || !password) {
      errBox.innerHTML = `${Icons.alert}<span>Please enter both your mobile number/email and password.</span>`;
      errBox.classList.remove('hidden');
      return;
    }

    submitBtn.disabled = true;
    submitBtn.innerHTML = '<span>Signing in…</span>';
    try {
      const data = await App.api('/api/auth/login', {
        method: 'POST',
        body: { identifier, password },
      });
      App.state.user = data.user;
      App.state.csrfToken = data.user.csrf_token;
      App.state.agency.demo_mode = Boolean(data.user.demo_mode);
      App.toast(`Welcome back, ${data.user.display_name}!`);
      if (data.user.role === 'admin') {
        App.navigate('admin', { adminSection: 'dashboard' });
      } else {
        App.navigate('shop', { shopSection: 'home' });
      }
    } catch (err) {
      errBox.innerHTML = `${Icons.alert}<span>${App.esc(err.message)}</span>`;
      errBox.classList.remove('hidden');
      submitBtn.disabled = false;
      submitBtn.innerHTML = `${Icons.lock}<span>Sign In</span>`;
    }
  });
};

Views.renderRegister = function renderRegister(root) {
  root.innerHTML = `
    <div class="auth-page">
      ${authHeaderHtml()}
      <main class="auth-container">
        <div class="auth-card auth-card-wide">
          <h1>Register Retail Shop</h1>
          <p class="auth-sub">Submit your shop details to request a wholesale account with Saibaba, Mahabubabad. New accounts are reviewed and approved by the agency owner.</p>

          <div id="reg-error" class="alert alert-error hidden"></div>

          <form id="register-form" novalidate>
            <div class="form-grid">
              <div class="form-group">
                <label class="form-label" for="reg-shop-name">Shop Name <span class="required">*</span></label>
                <input class="form-control" type="text" id="reg-shop-name" name="shop_name" placeholder="e.g. Sri Lakshmi Hardware" required maxlength="120" />
              </div>

              <div class="form-group">
                <label class="form-label" for="reg-owner-name">Owner / Contact Person <span class="required">*</span></label>
                <input class="form-control" type="text" id="reg-owner-name" name="owner_name" placeholder="Full name" required maxlength="100" />
              </div>

              <div class="form-group">
                <label class="form-label" for="reg-mobile">Mobile Number <span class="required">*</span></label>
                <input class="form-control" type="tel" id="reg-mobile" name="mobile" placeholder="10-digit mobile number" required inputmode="numeric" maxlength="14" />
                <span class="form-hint">You will use this mobile number to log in.</span>
              </div>

              <div class="form-group">
                <label class="form-label" for="reg-area">Area / Locality <span class="required">*</span></label>
                <input class="form-control" type="text" id="reg-area" name="area" placeholder="e.g. Station Road, Nehru Nagar" required maxlength="80" />
              </div>

              <div class="form-group col-span-2">
                <label class="form-label" for="reg-address">Shop Address <span class="required">*</span></label>
                <textarea class="form-control" id="reg-address" name="address" placeholder="Door number, street, landmark, Mahabubabad" required maxlength="300"></textarea>
              </div>

              <div class="form-group">
                <label class="form-label" for="reg-email">Email <span class="optional">(Optional)</span></label>
                <input class="form-control" type="email" id="reg-email" name="email" placeholder="shop@example.com" maxlength="150" />
              </div>

              <div class="form-group">
                <label class="form-label" for="reg-gst">GST Number <span class="optional">(Optional)</span></label>
                <input class="form-control" type="text" id="reg-gst" name="gst_number" placeholder="15-character GSTIN" maxlength="15" style="text-transform:uppercase;" />
              </div>

              <div class="form-group">
                <label class="form-label" for="reg-password">Password <span class="required">*</span></label>
                <input class="form-control" type="password" id="reg-password" name="password" placeholder="At least 8 characters" required minlength="8" autocomplete="new-password" />
              </div>

              <div class="form-group">
                <label class="form-label" for="reg-confirm">Confirm Password <span class="required">*</span></label>
                <input class="form-control" type="password" id="reg-confirm" name="confirm_password" placeholder="Re-enter password" required minlength="8" autocomplete="new-password" />
              </div>
            </div>

            <div class="alert alert-info" style="margin-top:16px;">
              ${Icons.clock}
              <span>For your security, new registrations stay <strong>pending admin approval</strong>. You cannot view wholesale prices or place orders until approved by Saibaba agency.</span>
            </div>

            <button type="submit" class="btn btn-primary btn-lg btn-block" id="reg-submit">
              ${Icons.store}
              <span>Submit Shop Registration</span>
            </button>
          </form>

          <div class="auth-switch">
            Already registered?
            <a href="#login" id="go-login-link" class="fw-700">Login here</a>
          </div>
        </div>
      </main>
    </div>
  `;

  bindAuthHeader(root);
  root.querySelector('#go-login-link').addEventListener('click', (e) => {
    e.preventDefault();
    App.navigate('login');
  });

  const form = root.querySelector('#register-form');
  const errBox = root.querySelector('#reg-error');
  const submitBtn = root.querySelector('#reg-submit');

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    errBox.classList.add('hidden');
    const payload = {
      shop_name: form.shop_name.value.trim(),
      owner_name: form.owner_name.value.trim(),
      mobile: form.mobile.value.trim(),
      area: form.area.value.trim(),
      address: form.address.value.trim(),
      email: form.email.value.trim(),
      gst_number: form.gst_number.value.trim().toUpperCase(),
      password: form.password.value,
      confirm_password: form.confirm_password.value,
    };

    if (payload.password !== payload.confirm_password) {
      errBox.innerHTML = `${Icons.alert}<span>Passwords do not match. Please re-enter carefully.</span>`;
      errBox.classList.remove('hidden');
      return;
    }

    submitBtn.disabled = true;
    submitBtn.innerHTML = '<span>Submitting registration…</span>';
    try {
      const data = await App.api('/api/auth/register', { method: 'POST', body: payload });
      App.state.lastRegistration = data.shop;
      App.navigate('register-success');
    } catch (err) {
      errBox.innerHTML = `${Icons.alert}<span>${App.esc(err.message)}</span>`;
      errBox.classList.remove('hidden');
      submitBtn.disabled = false;
      submitBtn.innerHTML = `${Icons.store}<span>Submit Shop Registration</span>`;
    }
  });
};

Views.renderRegisterSuccess = function renderRegisterSuccess(root) {
  const shop = App.state.lastRegistration || {};
  const e = (v) => App.esc(v);

  root.innerHTML = `
    <div class="auth-page">
      ${authHeaderHtml()}
      <main class="auth-container">
        <div class="auth-card status-card">
          <div class="status-icon-circle status-icon-amber">
            ${Icons.clock}
          </div>
          <h1>Registration Submitted</h1>
          <p class="auth-sub" style="margin-bottom:14px;">
            Thank you${shop.shop_name ? `, <strong>${e(shop.shop_name)}</strong>` : ''}! Your request has been received.
          </p>
          ${shop.shop_code ? `<p style="margin-bottom:16px;">Reference ID: <span class="badge badge-amber font-mono">${e(shop.shop_code)}</span></p>` : ''}
          <div class="alert alert-warning" style="text-align:left;">
            ${Icons.alert}
            <span>Your account is currently <strong>pending admin approval</strong>. Saibaba agency will verify and approve your shop shortly. Until approved, private catalog prices and ordering remain locked.</span>
          </div>
          <div style="display:flex;flex-wrap:wrap;gap:10px;justify-content:center;margin-top:20px;">
            <button type="button" class="btn btn-primary" id="succ-login">Go to Login</button>
            <button type="button" class="btn btn-outline" id="succ-home">Back to Home</button>
          </div>
        </div>
      </main>
    </div>
  `;

  bindAuthHeader(root);
  root.querySelector('#succ-login').addEventListener('click', () => App.navigate('login'));
  root.querySelector('#succ-home').addEventListener('click', () => App.navigate('landing'));
};

Views.renderShopStatusGate = function renderShopStatusGate(root) {
  const user = App.state.user;
  const shop = user?.shop || {};
  const status = shop.status || 'pending';
  const e = (v) => App.esc(v);
  const agencyPhone = App.state.agency?.agency_phone || '';

  let title = 'Waiting for Agency Approval';
  let iconClass = 'status-icon-amber';
  let iconSvg = Icons.clock;
  let message = 'Your shop account is pending review by Saibaba agency (Mahabubabad). Once the owner approves your account, you will be able to browse products, place orders, and view your private ledger.';

  if (status === 'inactive') {
    title = 'Account Currently Inactive';
    iconClass = 'status-icon-red';
    iconSvg = Icons.alert;
    message = 'Your retail shop account has been marked inactive. Please contact Saibaba agency to reactivate your account.';
  } else if (status === 'rejected') {
    title = 'Registration Not Approved';
    iconClass = 'status-icon-red';
    iconSvg = Icons.alert;
    message = 'Your shop registration was not approved at this time. Please contact Saibaba agency if you believe this is a mistake.';
  }

  root.innerHTML = `
    <div class="auth-page">
      ${authHeaderHtml()}
      <main class="auth-container">
        <div class="auth-card status-card">
          <div class="status-icon-circle ${iconClass}">${iconSvg}</div>
          <h1>${e(title)}</h1>
          <p class="auth-sub" style="margin-bottom:10px;">
            <strong>${e(shop.shop_name || 'Your Shop')}</strong>
            ${shop.shop_code ? ` &middot; <span class="font-mono">${e(shop.shop_code)}</span>` : ''}
          </p>
          <div style="margin-bottom:16px;">${App.statusBadge(status)}</div>
          <p style="color:var(--slate-600);font-size:14.5px;line-height:1.6;margin-bottom:20px;">${e(message)}</p>
          ${agencyPhone ? `<div class="alert alert-info" style="justify-content:center;">${Icons.phone}<span>Agency Contact: <a href="tel:${e(agencyPhone)}" class="fw-700">${e(agencyPhone)}</a></span></div>` : ''}
          <div style="display:flex;flex-wrap:wrap;gap:10px;justify-content:center;">
            <button type="button" class="btn btn-outline" id="gate-refresh">Check Status Again</button>
            <button type="button" class="btn btn-primary" id="gate-logout">${Icons.logout}<span>Logout</span></button>
          </div>
        </div>
      </main>
    </div>
  `;

  bindAuthHeader(root);
  root.querySelector('#gate-refresh').addEventListener('click', () => App.init());
  root.querySelector('#gate-logout').addEventListener('click', () => App.logout());
};
