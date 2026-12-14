// ═══════════════════════════════════════════════════════════════
// NextTHUxk — Update: 版本更新检查
// ═══════════════════════════════════════════════════════════════
var NX = NX || {};

NX.cmpVer = function (a, b) {
  const va = NX.parseReleaseVersion(a);
  const vb = NX.parseReleaseVersion(b);
  if (!va || !vb) return 0;
  for (let i = 0; i < 4; i++) {
    const delta = (va.parts[i] || 0) - (vb.parts[i] || 0);
    if (delta) return Math.sign(delta);
  }
  return Math.sign(va.date - vb.date);
};

NX.volNeedsRefresh = function (volTs) {
  if (!volTs) return true;
  const now = new Date();
  const hours = [8, 12, 16, 20];
  let lastUpdate = new Date(now);
  lastUpdate.setHours(hours[0], 0, 0, 0);
  for (let i = hours.length - 1; i >= 0; i--) {
    const t = new Date(now);
    t.setHours(hours[i], 0, 0, 0);
    if (now >= t) { lastUpdate = t; break; }
    if (i === 0) {
      lastUpdate = new Date(now);
      lastUpdate.setDate(lastUpdate.getDate() - 1);
      lastUpdate.setHours(hours[hours.length - 1], 0, 0, 0);
    }
  }
  return volTs < lastUpdate.getTime();
};

NX.fmtTime = function (ts) {
  if (!ts) return '无';
  const d = new Date(ts);
  return d.getMonth() + 1 + '/' + d.getDate() + ' ' + d.getHours() + ':' + String(d.getMinutes()).padStart(2, '0');
};

// 仅取 Release 开头 IMPORTANT 提示块的纯文本。禁止将远端内容作为 HTML 插入。
NX.releaseNotice = function (body) {
  const lines = typeof body === 'string' ? body.trimStart().split(/\r?\n/) : [];
  if (lines.shift()?.trim() !== '> [!IMPORTANT]') return '';
  const text = [];
  for (const line of lines) {
    if (!line.startsWith('>')) break;
    text.push(line.slice(1).trim());
  }
  return text.join(' ').trim().slice(0, 360);
};

NX.showReleaseNotice = function (notice, key) {
  const db = NX.state.$('nextthuxk-dashboard');
  if (!db || !notice) return;
  const old = NX.state.$('nextthuxk-release-notice');
  if (old?.dataset.noticeKey === key) return;
  old?.remove();
  const box = document.createElement('div');
  box.id = 'nextthuxk-release-notice';
  box.dataset.noticeKey = key;
  box.className = 'nx-lg-banner';
  box.setAttribute('role', 'status');
  const text = document.createElement('span');
  text.textContent = notice;
  const close = document.createElement('button');
  close.type = 'button';
  close.textContent = '知道了';
  close.style.flexShrink = '0';
  close.onclick = () => {
    box.remove();
    NX.store.set('dismissedReleaseNotice', key);
  };
  box.append(text, close);
  db.prepend(box);
};

NX.checkUpdate = async function () {
  const { store, CUR_VER, RELEASE_VER, DANGEROUS_VERS } = NX;
  if (DANGEROUS_VERS.includes(CUR_VER)) {
    NX.showDangerBanner();
    return;
  }
  const { state } = NX;
  if (!state.updateTimer) {
    state.updateTimer = setInterval(() => NX.checkUpdate(), 30 * 60 * 1000);
  }
  try {
    const lastCheck = await store.get('lastUpdateCheck');
    if (lastCheck && Date.now() - lastCheck < 30 * 60 * 1000) return;
    const resp = await fetch('https://api.github.com/repos/smartThise/NextTHUxk/releases/latest', { cache: 'no-store' });
    if (!resp.ok) return;
    const data = await resp.json();
    await store.set('lastUpdateCheck', Date.now());
    const remote = (data.tag_name || '').replace(/^v/, '');
    if (!NX.parseReleaseVersion(remote) || NX.cmpVer(remote, RELEASE_VER) < 0) return;
    if (NX.cmpVer(remote, RELEASE_VER) > 0) {
      NX.showUpdateBanner(remote, 'https://github.com/smartThise/NextTHUxk/releases/latest');
    }
    const notice = NX.releaseNotice(data.body);
    const key = remote + ':' + notice;
    if (notice && await store.get('dismissedReleaseNotice') !== key) {
      NX.showReleaseNotice(notice, key);
    }
  } catch (e) { /* silent */ }
};

NX.showUpdateBanner = function (ver, url) {
  const { esc } = NX;
  const $ = NX.state.$;
  const existing = $('nextthuxk-update-banner');
  if (existing) return;
  const db = $('nextthuxk-dashboard');
  if (!db) return;
  const banner = document.createElement('div');
  banner.id = 'nextthuxk-update-banner';
  banner.innerHTML =
    '<div class="nx-lg-banner">' +
    '<span>发现新版本 <b>v' + esc(ver) + '</b>，建议更新获取最新功能与修复' +
    '<br><small style="opacity:.72;font-weight:400">请先导出需保留的草稿，再按发布页说明更新。</small></span>' +
    '<div style="display:flex;gap:8px;align-items:center;">' +
    '<a href="' + url + '" target="_blank" style="color:inherit;background:rgba(29,31,36,.06);padding:4px 12px;border-radius:8px;text-decoration:none;font-size:12px;font-weight:600;">前往下载</a>' +
    '<button id="nextthuxk-update-close" style="background:none;border:none;color:inherit;cursor:pointer;font-size:15px;line-height:1;">✕</button>' +
    '</div></div>';
  db.prepend(banner);
  $('nextthuxk-update-close').onclick = () => banner.remove();
};

NX.showDangerBanner = function () {
  const { esc, CUR_VER } = NX;
  const $ = NX.state.$;
  const existing = $('nextthuxk-danger-banner');
  if (existing) return;
  const db = $('nextthuxk-dashboard');
  if (!db) return;
  const banner = document.createElement('div');
  banner.id = 'nextthuxk-danger-banner';
  banner.innerHTML =
    '<div class="nx-lg-banner" style="border-color:rgba(220,38,38,.28);">' +
    '<span>当前版本 <b style="color:var(--nx-red)">v' + esc(CUR_VER) + '</b> 存在严重错误，请立即升级到 <a href="https://github.com/smartThise/NextTHUxk/releases/latest" target="_blank" style="color:var(--nx-red);font-weight:700;text-decoration:underline">最新版本</a>' +
    '<br><small style="opacity:.72;font-weight:400">安装前请先在 <b>chrome://extensions 移除本版本</b>，避免新旧实例冲突</small></span>' +
    '<button id="nextthuxk-danger-close" style="background:none;border:none;color:inherit;cursor:pointer;font-size:15px;line-height:1;">✕</button>' +
    '</div>';
  db.prepend(banner);
  $('nextthuxk-danger-close').onclick = () => banner.remove();
};
