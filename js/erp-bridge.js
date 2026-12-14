// ============================================================================
// CHITOPIA CONSUMER WEB (chitopia.co) <-> ADMIN ERP (admin.chitopia.co) BRIDGE
// Safe Read-Only (public_cms_banners, stores) & Write-Only (franchise_leads)
// via Supabase anon RLS. Zero secrets; degrades gracefully when unconfigured.
// ============================================================================
(function () {
  window.CHITOPIA_ERP_CONFIG = window.CHITOPIA_ERP_CONFIG || {
    // Fill these 2 public values once Supabase project is created (Step 1 of Go-Live)
    supabaseUrl: '',
    supabaseAnonKey: '',
    erpAdminUrl: 'https://admin.chitopia.co',
  };

  function isConfigured() {
    var cfg = window.CHITOPIA_ERP_CONFIG;
    return !!(cfg && cfg.supabaseUrl && cfg.supabaseAnonKey && cfg.supabaseUrl.indexOf('http') === 0);
  }

  function restHeaders(extra) {
    var cfg = window.CHITOPIA_ERP_CONFIG;
    var h = {
      apikey: cfg.supabaseAnonKey,
      Authorization: 'Bearer ' + cfg.supabaseAnonKey,
      'Content-Type': 'application/json',
    };
    if (extra) {
      Object.keys(extra).forEach(function (k) { h[k] = extra[k]; });
    }
    return h;
  }

  // 1. Fetch active promo banners & public stores from ERP CMS (Read-Only anon RLS)
  async function syncPublicCmsFromErp() {
    if (!isConfigured()) return;
    var cfg = window.CHITOPIA_ERP_CONFIG;
    try {
      var res = await fetch(
        cfg.supabaseUrl + '/rest/v1/public_cms_banners?is_active=eq.true&order=sort_order.asc&select=title_en,title_ko,sub_en,sub_ko,desc_en,desc_ko,img_url,btn_link',
        { headers: restHeaders() }
      );
      if (res.ok) {
        var rows = await res.json();
        if (Array.isArray(rows) && rows.length > 0) {
          var mapped = rows.map(function (b) {
            return {
              active: true,
              sub: b.sub_en || 'PROMOTION',
              sub_ko: b.sub_ko || '안내',
              title: b.title_en,
              title_ko: b.title_ko || b.title_en,
              desc: b.desc_en || '',
              desc_ko: b.desc_ko || b.desc_en || '',
              img: b.img_url || 'img/brand/bgc_booth_1.jpg',
              btn_link: b.btn_link || '#menu',
            };
          });
          localStorage.setItem('chitopia_promo_banners', JSON.stringify(mapped));
          if (typeof window.initEntryPopup === 'function') {
            window.initEntryPopup();
          }
        }
      }
    } catch (err) {
      // Keep static fallback seamlessly
      console.warn('[CHITOPIA ERP Bridge] CMS sync skipped:', err && err.message ? err.message : err);
    }
  }

  // 2. Submit Franchise / B2B Inquiry directly into ERP `franchise_leads` (Write-Only anon RLS)
  async function submitLeadToErp(kind, formEl) {
    var inputs = formEl.querySelectorAll('input, select, textarea');
    var getVal = function (name, fallbackIdx) {
      var named = formEl.querySelector('[name="' + name + '"]');
      if (named) return (named.value || '').trim();
      return inputs[fallbackIdx] ? (inputs[fallbackIdx].value || '').trim() : '';
    };

    var payload = {
      inquiry_type: kind === 'franchise' ? 'franchise' : 'b2b',
      full_name: getVal('full_name', 0) || 'Website Visitor',
      phone: getVal('phone', 1) || '-',
      email: getVal('email', 2) || null,
      target_area: kind === 'franchise' ? getVal('target_area', 3) : getVal('company', 3),
      preferred_format: kind === 'franchise' ? getVal('preferred_format', 4) : 'B2B / General Inquiry',
      message: getVal('message', kind === 'franchise' ? 5 : 4) || '',
      stage: 'New',
    };

    // Always store a local confirmation record for resilience
    try {
      var localLeads = JSON.parse(localStorage.getItem('chitopia_outbound_leads') || '[]');
      localLeads.unshift(Object.assign({ submitted_at: new Date().toISOString() }, payload));
      localStorage.setItem('chitopia_outbound_leads', JSON.stringify(localLeads.slice(0, 20)));
    } catch (e) {}

    if (!isConfigured()) {
      return { synced: false, mode: 'static-fallback', payload: payload };
    }

    try {
      var res = await fetch(window.CHITOPIA_ERP_CONFIG.supabaseUrl + '/rest/v1/franchise_leads', {
        method: 'POST',
        headers: restHeaders({ Prefer: 'return=minimal' }),
        body: JSON.stringify(payload),
      });
      return { synced: res.ok, status: res.status, mode: 'live-supabase', payload: payload };
    } catch (err) {
      return { synced: false, mode: 'network-error', error: String(err) };
    }
  }

  window.ChitopiaErpBridge = {
    isConfigured: isConfigured,
    syncPublicCmsFromErp: syncPublicCmsFromErp,
    submitLeadToErp: submitLeadToErp,
  };

  document.addEventListener('DOMContentLoaded', function () {
    syncPublicCmsFromErp();
  });
})();
