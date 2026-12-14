// ═══════════════════════════════════════════════════════════════
// NextTHUxk — Entry Point: HTML 模板、Shadow DOM、事件绑定、启动流程
// ═══════════════════════════════════════════════════════════════
(async function () {
'use strict';

// ─── Entry Guard ──────────────────────────────────────────────
if (window.parent !== window) return;
if (!/zhjwxk|zhjw\.cic|webvpn/.test(location.hostname)) return;

const { browser: _browser, TAG, DATA_VER, store, state, baseFlag,
  launch: _origLaunch, fetchTrainingPlan, fetchCourseCatalog, fetchVolunteer,
  fetchSelectedCourses, fetchQueueData, fetchCandidateCourses,
  mergeStaticData, renderCourses, renderPlan,
  renderPreviewTT, renderStageCart, renderDrafts, filterCourses,
  renderPlanView, refreshSelected, showXkResult, volNeedsRefresh,
  checkUpdate } = NX;

console.log(TAG, 'v' + (NX.CUR_VER || '?') + ' 构建 ' + (NX.BUILD || '?') + ' loading on', location.href);

// ─── Init Config State ────────────────────────────────────────
state.SEM = (location.href.match(/p_xnxq=([^&]+)/) || ['', ''])[1];
state.BASE = location.origin;
state.isZhjwxk = location.hostname === 'zhjwxk.cic.tsinghua.edu.cn';
state.isZhjw = location.hostname === 'zhjw.cic.tsinghua.edu.cn';
// WebVPN (#21)：页面形如 /http|https/<encoded-host>/<原路径>。
// BASE 必须保留编码站点前缀，否则所有请求都会打到 webvpn 根目录下 404。
state.isWebvpn = location.hostname === 'webvpn.tsinghua.edu.cn';
const WEBVPN_PREFIX_RE = /^\/(https?)\/([0-9a-f]{32,})(?=\/|$)/i;
// 两个教务站点在清华 WebVPN 资源入口中使用的主机段。
const XK_PROXY_HOST = '77726476706e69737468656265737421eaff4b8b3f3b2653770bc7b88b5c2d320506b1aec738590a49ba';
const JW_PROXY_HOST = '77726476706e69737468656265737421eaff4b8b69336153301c9aa596522b20bc86e6e559a9b290';
const portalHome = state.isWebvpn && location.pathname === '/';
const resumeKey = 'nextthuxk_open_workbench';
if (state.isWebvpn && !portalHome) {
  const prefix = location.pathname.match(WEBVPN_PREFIX_RE);
  if (!prefix) return;
  const proxyHost = prefix[2].toLowerCase();
  state.isZhjwxk = proxyHost === XK_PROXY_HOST;
  state.isZhjw = proxyHost === JW_PROXY_HOST;
  if (!state.isZhjwxk && !state.isZhjw) return;
  state.BASE += prefix[0];
}

// ─── Load CSS ─────────────────────────────────────────────────
let cssText = '';
try {
  const cssResp = await fetch(_browser.runtime.getURL('content.css'));
  cssText = await cssResp.text();
} catch (e) {
  console.warn(TAG, 'CSS load failed, using empty:', e);
}

// ─── HTML Template ────────────────────────────────────────────
const HTML = `
<svg width="0" height="0" style="position:absolute" aria-hidden="true">
  <!-- 液态玻璃折射滤镜：径向 displacement map（中心不位移/边缘强弯折 = 透镜效应） -->
  <filter id="lg-refract" x="-20%" y="-20%" width="140%" height="140%" color-interpolation-filters="sRGB">
    <feImage href="data:image/svg+xml;charset=utf-8,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="400" height="400"><defs><radialGradient id="m" cx="50%" cy="50%" r="50%"><stop offset="0%" stop-color="rgb(128,128,128)"/><stop offset="72%" stop-color="rgb(128,128,128)"/><stop offset="100%" stop-color="rgb(230,230,230)"/></radialGradient></defs><rect width="400" height="400" fill="url(#m)"/></svg>')}" result="map" x="0" y="0" width="100%" height="100%" preserveAspectRatio="none"/>
    <feDisplacementMap in="SourceGraphic" in2="map" scale="46" xChannelSelector="R" yChannelSelector="G"/>
  </filter>
</svg>
<div id="nextthuxk-inner">
  <button id="nextthuxk-launch" title="启动 NextTHUxk 下一代选课"><span class="othu-logo" style="font-size:13px"><span class="lp">(</span><span class="word"><i>O</i><i>n</i><i>e</i></span><span></span><span class="lp"> </span><span class="tu">T</span><span class="tu">H</span><span class="tu">U</span><span class="lp">)</span></span><span>NextTHUxk</span></button>
  <div id="nextthuxk-toast" class="nx-toast"></div>
  <div id="nextthuxk-dashboard">
  <div class="nx-modal-mask" id="nextthuxk-modal">
    <div class="nx-modal">
      <div class="nx-modal-head">
        <div class="nx-modal-title" id="nextthuxk-modal-title">课程详情</div>
        <button class="nx-modal-close" id="nextthuxk-modal-close">✕</button>
      </div>
      <div id="nextthuxk-modal-volunteer" class="nx-modal-volunteer"></div>
      <div class="nx-modal-body" id="nextthuxk-modal-body"><div class="nx-modal-loading">加载中…</div></div>
    </div>
  </div>
  <div class="nx-zy-modal-mask" id="nextthuxk-zy-modal">
    <div class="nx-zy-modal" role="dialog" aria-modal="true" aria-labelledby="nx-mark-title">
      <div class="nx-zy-modal-head">
        <div class="nx-zy-modal-title" id="nx-mark-title">本地标注志愿</div>
        <button type="button" class="nx-modal-close" id="nextthuxk-zy-modal-close" aria-label="取消标注">✕</button>
      </div>
      <div class="nx-zy-modal-body" id="nextthuxk-zy-modal-body"></div>
      <div class="nx-zy-modal-foot">
        <span role="status" id="nx-mark-status"></span>
        <button type="button" class="nx-zy-ok" id="nextthuxk-zy-modal-ok">保存到本机</button>
      </div>
    </div>
  </div>

          <div class="nx-modal-mask" id="nextthuxk-drop-modal">
            <div class="nx-modal" style="width:440px">
              <div class="nx-modal-head"><span class="nx-modal-title" id="nextthuxk-drop-title" style="color:#b42332">即将退选</span><button class="nx-modal-close" id="nextthuxk-drop-no">×</button></div>
              <div style="padding:22px 24px 6px;text-align:center">
                <div style="font-size:44px;line-height:1;margin-bottom:14px">⚠️</div>
                <div style="font-size:17px;font-weight:700;color:var(--nx-ink);margin-bottom:8px" id="nextthuxk-drop-title2">此课程即将退选，请确认！</div>
                <div style="font-size:12px;color:var(--nx-ink-soft);line-height:1.6" id="nextthuxk-drop-sub"></div>
              </div>
              <div style="display:flex;gap:10px;padding:18px 24px 22px;justify-content:center">
                <button class="nx-stage-btn" id="nextthuxk-drop-no2" style="min-width:120px;height:38px;font-size:14px">取消</button>
                <button class="nx-stage-btn" id="nextthuxk-drop-ok" style="min-width:120px;height:38px;font-size:14px;background:#b42332;color:#fff;border:none">确认退选</button>
              </div>
            </div>
          </div>
    <div class="nx-header">
      <div class="nx-logo"><span class="othu-logo" style="font-size:14px"><span class="lp">(</span><span class="word"><i>O</i><i>n</i><i>e</i></span><span></span><span class="lp"> </span><span class="tu">T</span><span class="tu">H</span><span class="tu">U</span><span class="lp">)</span></span><span>NextTHUxk</span><span id="nx-build-tag">${NX.BUILD || ''}</span> <span id="nextthuxk-phase-tag" style="display:none"></span></div>
      <div class="nx-header-actions">
        <span id="nextthuxk-cache-info" class="nx-cache-info"></span>
        <div class="nx-pill-group">
          <select id="nextthuxk-sem" class="nx-sem-select" title="自动定位最新学期 · 点击可切换"></select>
          <button id="nextthuxk-grade" class="nx-ghost-btn" title="点击修改年级"></button>
          <button id="nextthuxk-theme" class="nx-ghost-btn" title="切换浅色 / 深色外观">浅色</button>
          <button id="nextthuxk-check-update" class="nx-ghost-btn">检查更新</button>
          <a class="nx-ghost-btn" href="https://github.com/smartThise/NextTHUxk" target="_blank" rel="noopener noreferrer" aria-label="前往 GitHub" title="前往 GitHub">
            <svg width="16" height="16" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">
              <path d="M6.766 11.328c-2.063-.25-3.516-1.734-3.516-3.656 0-.781.281-1.625.75-2.188-.203-.515-.172-1.609.063-2.062.625-.078 1.468.25 1.968.703.594-.187 1.219-.281 1.985-.281.765 0 1.39.094 1.953.265.484-.437 1.344-.765 1.969-.687.218.422.25 1.515.046 2.047.5.593.766 1.39.766 2.203 0 1.922-1.453 3.375-3.547 3.64.531.344.89 1.094.89 1.954v1.625c0 .468.391.734.86.547C13.781 14.359 16 11.53 16 8.03 16 3.61 12.406 0 7.984 0 3.563 0 0 3.61 0 8.031a7.88 7.88 0 0 0 5.172 7.422c.422.156.828-.125.828-.547v-1.25c-.219.094-.5.156-.75.156-1.031 0-1.64-.562-2.078-1.609-.172-.422-.36-.672-.719-.719-.187-.015-.25-.093-.25-.187 0-.188.313-.328.625-.328.453 0 .844.281 1.25.86.313.452.64.655 1.031.655s.641-.14 1-.5c.266-.265.47-.5.657-.656"/>
            </svg>
          </a>
          <button class="nx-exit" id="nextthuxk-exit">返回原系统</button>
        </div>
      </div>
    </div>
    <div class="nx-studio-bar">
      <div class="nx-stat-pills">
        <button type="button" class="nx-stat-pill" id="nx-stat-selected" title="点击筛选已选课程">已选 0 门 · 0 学分</button>
        <button type="button" class="nx-stat-pill" id="nx-stat-plan" style="display:none" title="点击查看培养方案">培养方案 0/0 学分</button>
        <button type="button" class="nx-stat-pill" id="nx-stat-stage" title="点击打开暂存箱">暂存 0 门 · 草稿 0 份</button>
      </div>
    </div>
    <div class="nx-main" id="nx-two-col">
      <div class="nx-left" id="nx-left-col">
        <div class="nx-search-bar">
          <div class="nx-search-row">
            <div class="nx-search-wrap">
              <input type="text" class="nx-search" id="nextthuxk-search" placeholder="搜索课程名称、教师、课程号…">
              <button type="button" class="nx-search-clear" id="nextthuxk-search-clear" aria-label="清空搜索">×</button>
            </div>
            <button type="button" id="nx-filter-toggle" class="nx-filter-btn" aria-expanded="false">更多筛选</button>
          </div>
          <div class="nx-filters" id="nextthuxk-filters">
            <button class="nx-chip on" data-f="plan">培养方案</button>
            <button class="nx-chip" data-f="all">全部</button>
            <button class="nx-chip" data-f="available">可选</button>
            <button class="nx-chip" data-f="selected">已选</button>
            <button class="nx-chip" data-f="favorites">只看收藏</button>
            <button class="nx-chip" data-f="required">必修</button>
            <button class="nx-chip" data-f="elective">限选</button>
            <button class="nx-chip" data-f="sports">体育</button>
            <button class="nx-chip" data-f="queue">我的队列</button>
          </div>
          <div id="nx-filter-body" class="nx-filter-details" style="display:none">
            <fieldset class="nx-weekday-filter" id="nx-filter-weekdays">
              <legend>上课星期</legend>
              <div class="nx-weekday-options">
                ${[...'一二三四五六日'].map((day, i) => `<label class="nx-weekday-option"><input type="checkbox" value="${i + 1}"><span>周${day}</span></label>`).join('')}
                <select id="nx-filter-day-mode" class="nx-zy-select" aria-label="星期筛选方式"><option value="include">包含所选</option><option value="exclude">排除所选</option></select>
                <button id="nx-filter-day-clear" type="button" class="nx-stage-btn" disabled>清空</button>
              </div>
            </fieldset>
            <div class="nx-filter-grid">
              <select id="nx-filter-dept" class="nx-zy-select" aria-label="开课院系">
                <option value="">开课院系不限</option>
                ${Object.entries(NX.DEPT_CODES).map(([name, code]) => '<option value="' + code + '">' + NX.esc(name) + '</option>').join('')}
              </select>
              <select id="nx-filter-conflict" class="nx-zy-select"><option value="">不限制冲突</option><option value="noconflict">仅无冲突</option><option value="conflict">仅冲突</option></select>
              <select id="nx-filter-credits" class="nx-zy-select"><option value="">全部学分</option><option value="1">1学分</option><option value="2">2学分</option><option value="3">3学分</option><option value="4">4学分</option><option value="5+">5+学分</option></select>
              <select id="nx-filter-period" class="nx-zy-select"><option value="">不限大节</option><option value="1">第1大节</option><option value="2">第2大节</option><option value="3">第3大节</option><option value="4">第4大节</option><option value="5">第5大节</option><option value="6">第6大节</option></select>
              <select id="nx-filter-review-count" class="nx-zy-select" aria-label="社区点评条数">
                <option value="">点评条数：不限</option><option value="1">有点评</option><option value="5">点评 ≥ 5 条</option>
              </select>
              <select id="nx-filter-review-rating" class="nx-zy-select" aria-label="社区评分">
                <option value="">社区评分：不限</option><option value="4.5">★ ≥ 4.5 好评</option><option value="4">★ ≥ 4.0</option><option value="low">★ ≤ 3.0 避雷线</option>
              </select>
              <select id="nx-sort-by" class="nx-zy-select"><option value="">排序: 默认目录序</option><option value="rate_desc">社区评分 高→低</option><option value="rate_asc">社区评分 低→高</option><option value="cnt_desc">点评数 多→少</option></select>
              <select id="nx-filter-tongshi" class="nx-zy-select"><option value="">通识课组: 不限</option>${Object.entries(NX.TONGSHI_GROUPS).map(([code, label]) => '<option value="' + code + '">' + label + '</option>').join('')}</select>
              <select id="nx-filter-feature" class="nx-zy-select"><option value="">课程特色: 不限</option><option value="专题研讨课">专题研讨课</option><option value="全外文授课">全外文授课</option><option value="外文授课比例≥50%">双语课(外文≥50%)</option><option value="外文教材">双语课(外文教材)</option><option value="实践课">实践课</option><option value="实验课">实验课</option><option value="挑战性学习">挑战性学习课程</option><option value="文化素质核心课">文化素质核心课</option><option value="文化素质课">文化素质课</option><option value="新生研讨课">新生研讨课</option><option value="混合式教学">混合式教学</option><option value="精品课">精品课</option><option value="认证外文课">认证外文课</option><option value="通识荣誉课">通识荣誉课</option><option value="通识选修课">通识选修课</option><option value="语言类">语言类课程</option><option value="通识英语">通识英语</option><option value="公共英语">公共英语</option></select>
              <select id="nx-filter-grade-filter" class="nx-zy-select"><option value="">年级: 不限</option><option value="2026">2026级</option><option value="2025">2025级</option><option value="2024">2024级</option><option value="2023">2023级</option><option value="2022">2022级</option><option value="2021">2021级</option><option value="2020">2020级</option><option value="2019">2019级</option></select>
              <select id="nx-filter-bksrem" class="nx-zy-select"><option value="">本科余量: 不限</option><option value=">0">本科余量&gt;0</option></select>
              <select id="nx-filter-yjsrem" class="nx-zy-select"><option value="">研院余量: 不限</option><option value=">0">研究生余量&gt;0</option></select>
            </div>
            <input type="text" id="nx-filter-xknote" class="nx-inp" style="padding:7px 11px;font-size:12px" placeholder="选课文字说明搜索（关键词过滤）">
            <div class="nx-filter-hint">时间筛选仅显示能识别上课时间的课程。跨校课程请以通知为准。</div>
          </div>
        </div>
        <div class="nx-list" id="nextthuxk-list"><div class="nx-empty">点击右下角「NextTHUxk」按钮开始</div></div>
      </div>
      <div class="nx-col-divider" id="nx-col-divider" role="separator" aria-orientation="vertical" title="拖动调节左右栏宽度 · 双击重置默认比例"><span class="nx-col-divider-line"></span></div>
      <div class="nx-right" id="nx-right-col">
        <div class="nx-rtabs-bar">
          <div class="nx-rtabs" id="nextthuxk-rtabs" role="tablist">
            <button type="button" class="nx-rtab active" data-rtab="preview" role="tab" aria-selected="true">课表预览</button>
            <button type="button" class="nx-rtab" data-rtab="volunteer" role="tab" aria-controls="nx-volunteer-panel" aria-selected="false">志愿</button>
            <button type="button" class="nx-rtab" data-rtab="stage" role="tab" aria-selected="false">暂存箱<span class="nx-rtab-cnt" id="nx-stage-tab-cnt">0</span></button>
            <button type="button" class="nx-rtab" data-rtab="drafts" role="tab" aria-selected="false">草稿<span class="nx-rtab-cnt" id="nx-draft-tab-cnt">0</span></button>
            <button type="button" class="nx-rtab" data-rtab="ai" role="tab" aria-selected="false">AI 助手</button>
          </div>
        </div>
        <div class="nx-right-scroll">
          <div class="nx-rtab-pane active" data-rtab-pane="preview">
            <div class="nx-panel-card nx-pv-card">
              <div class="nx-pv-head">
                <div class="nx-pv-title-group">
                  <span class="nx-pv-title">课表预览</span>
                  <span class="nx-pv-summary" id="nx-pv-summary">0 门 · 0 学分</span>
                  <span id="nextthuxk-preview-info" class="nx-pv-mode-label" style="display:none">当前已选</span>
                </div>
                <div class="nx-pv-seg" role="group" aria-label="课表数据源">
                  <button type="button" class="nx-pv-seg-btn active" id="nx-pv-mode-selected" data-pv="selected">当前已选</button>
                  <button type="button" class="nx-pv-seg-btn" id="nx-pv-mode-stage" data-pv="stage">预览暂存</button>
                  <button type="button" class="nx-pv-seg-btn" id="nx-pv-mode-draft" data-pv="draft" style="display:none">草稿</button>
                </div>
              </div>
              <div class="nx-pv-bar">
                <div class="nx-pv-bar-left">
                  <span class="nx-conflict-pill is-ok" id="nx-pv-conflict-pill">无时间冲突</span>
                  <button type="button" class="nx-stage-btn" id="nx-pv-mark" style="display:none">本地标注志愿</button>
                  <button class="nx-stage-btn" id="nextthuxk-preview-reset" style="display:none">返回当前已选</button>
                </div>
                <div class="nx-pv-bar-right">
                  <label class="nx-pv-weekend-option"><input type="checkbox" id="nx-pv-hide-weekends">隐藏周末</label>
                  <button class="nx-stage-btn" id="nextthuxk-add-manual">＋ 添加占用</button>
                </div>
              </div>
              <div id="nextthuxk-preview-tt"><div class="nx-st">选课后自动生成预览</div></div>
            </div>
            <div class="nx-panel-card" id="nextthuxk-queue-sec" style="display:none"><div class="nx-sec-title">候选队列 <span id="nextthuxk-queue-count" class="nx-queue-cnt"></span></div><div id="nextthuxk-queue-list"></div></div>
          </div>

          <div class="nx-rtab-pane" id="nx-volunteer-panel" data-rtab-pane="volunteer" role="tabpanel" aria-label="志愿">
            <div class="nx-panel-card">
              <div class="nx-vol-head">
                <div class="nx-sec-title" style="margin:0">已选志愿 <span class="nx-stage-sub" id="nx-volunteer-count"></span></div>
                <button type="button" class="nx-stage-btn" id="nx-vol-mark" style="display:none">本地标注志愿</button>
                <span class="nx-vol-head-tip">百分比为预选估算 · 悬停「满」查看占位课</span>
              </div>
              <p class="nx-volunteer-hint" id="nx-volunteer-hint" role="status" aria-live="polite"></p>
              <div id="nx-volunteer-list"></div>
            </div>
          </div>

          <div class="nx-rtab-pane" data-rtab-pane="stage">
            <div class="nx-panel-card">
              <div class="nx-stage-summary-bar">
                <div class="nx-stage-summary-meta">
                  <span class="nx-sec-title" style="margin:0">暂存箱</span>
                  <span class="nx-stage-sub" id="nx-stage-summary">0 门课程 · 0 个班次</span>
                </div>
                <div class="nx-stage-top-acts">
                  <button class="nx-stage-btn is-primary" id="nextthuxk-preview-stage">预览暂存</button>
                  <button class="nx-stage-btn" id="nextthuxk-export">导出 JSON</button>
                  <button class="nx-stage-btn" id="nextthuxk-import">导入 JSON</button>
                </div>
              </div>
              <div id="nextthuxk-import-area" class="nx-import-box" style="display:none">
                <textarea class="nx-inp nx-ta" id="nextthuxk-import-data" placeholder="粘贴 OneTHU / NextTHUxk 导出的 JSON 课表数据…" style="font-size:11.5px"></textarea>
                <div style="display:flex;gap:6px;margin-top:8px">
                  <button class="nx-stage-btn is-primary" id="nextthuxk-import-confirm">确认导入到暂存箱</button>
                  <button class="nx-stage-btn" id="nextthuxk-import-cancel">取消</button>
                </div>
              </div>
              <div id="nextthuxk-stage-list" class="nx-stage-groups"><div class="nx-st">暂无暂存课程，点击课程卡片上的「暂存」加入对比</div></div>
              <div id="nextthuxk-stage-conflict" style="margin-top:8px"></div>
              <div class="nx-stage-draft-bar">
                <input type="text" class="nx-inp" id="nextthuxk-draft-name" placeholder="输入草稿名称（如：方案A）" style="flex:1;padding:7px 11px;font-size:12px;min-width:120px">
                <button class="nx-stage-btn is-primary" id="nextthuxk-save-draft">存为草稿</button>
                <button class="nx-stage-btn" id="nextthuxk-save-selected">存当前选课</button>
              </div>
            </div>
            <details class="nx-panel-card nx-plan-overview">
              <summary class="nx-plan-overview-sum">培养方案学分概览 <span id="nextthuxk-plan-detail" class="nx-plan-overview-sub"></span></summary>
              <div id="nextthuxk-plan" class="nx-plans" style="margin-top:10px"><div class="nx-st">等待加载…</div></div>
            </details>
          </div>

          <div class="nx-rtab-pane" data-rtab-pane="drafts">
            <div class="nx-panel-card">
              <div class="nx-stage-summary-bar" style="margin-bottom:12px">
                <div class="nx-stage-summary-meta">
                  <span class="nx-sec-title" style="margin:0">选课草稿</span>
                  <span class="nx-stage-sub">随时载入到暂存箱、对比预览或一键提交</span>
                </div>
                <div class="nx-stage-top-acts">
                  <button class="nx-stage-btn" id="nx-draft-save-cur">＋ 存当前已选为草稿</button>
                </div>
              </div>
              <div id="nextthuxk-drafts"><div class="nx-st">暂无已保存草稿，可在「暂存箱」中保存方案或点击右上角保存当前已选课表</div></div>
            </div>
          </div>

          <div class="nx-rtab-pane" data-rtab-pane="ai">
            <div class="nx-panel-card">
              <div class="nx-sec-title">AI 接口配置</div>
              <div class="nx-ai">
                <div class="nx-ai-row">
                  <label class="nx-ai-field">
                    <span>协议格式</span>
                    <select class="nx-zy-select" id="nextthuxk-ai-format">
                      <option value="chat_completions">Chat Completions (/chat/completions)</option>
                      <option value="responses">Responses API (/responses)</option>
                      <option value="anthropic_messages">Anthropic Messages (/messages)</option>
                    </select>
                  </label>
                  <label class="nx-ai-field">
                    <span>接口路径模式</span>
                    <select class="nx-zy-select" id="nextthuxk-ai-url-mode">
                      <option value="auto">系统默认补全（填 Base URL）</option>
                      <option value="exact">完整自定义 URL（原样发送）</option>
                    </select>
                  </label>
                </div>
                <label class="nx-ai-field">
                  <span>API 地址</span>
                  <input type="text" class="nx-inp" id="nextthuxk-api" placeholder="API Base URL（如 https://api.openai.com/v1）">
                </label>
                <div id="nextthuxk-ai-url-preview" class="nx-ai-url-preview">自动补全模式：将按所选协议自动补齐 /chat/completions（裸域名自动加 /v1）</div>
                <div class="nx-ai-row">
                  <label class="nx-ai-field">
                    <span>模型名称</span>
                    <input type="text" class="nx-inp" id="nextthuxk-model" placeholder="模型名称（如 gpt-4o-mini、deepseek-chat）">
                  </label>
                  <label class="nx-ai-field">
                    <span>API Token / Key</span>
                    <input type="password" class="nx-inp" id="nextthuxk-token" placeholder="API Token">
                  </label>
                </div>
                <label class="nx-ai-field">
                  <span>我的选课偏好</span>
                  <textarea class="nx-inp nx-ta" id="nextthuxk-pref" placeholder="我的选课偏好（如：周五下午空出来、优先给分好的老师、学分凑满30）"></textarea>
                </label>
              </div>
            </div>
            <div class="nx-panel-card"><div class="nx-sec-title">AI 课程搜索</div><div style="font-size:11.5px;color:var(--nx-ink-soft);margin-bottom:8px">基于当前筛选结果 + 当前预览课表，AI 在不冲突的课程中推荐</div><div class="nx-ai"><textarea class="nx-inp nx-ta" id="nextthuxk-ai-search-prompt" placeholder="描述你想要的课（如：想选一门好拿A的通识课、周四下午有空的任选、推荐一门有趣的体育课…）" style="min-height:56px"></textarea><button class="nx-ai-btn" id="nextthuxk-ai-search">AI 搜索推荐</button><div id="nextthuxk-ai-search-st" class="nx-st"></div><div id="nextthuxk-ai-search-results"></div></div></div>
            <div class="nx-panel-card"><div class="nx-sec-title">AI 智能排课</div><div style="font-size:11.5px;color:var(--nx-ink-soft);margin-bottom:8px">AI 根据必修/体育课 + 偏好自动生成完整课表方案</div><div class="nx-ai"><button class="nx-ai-btn" id="nextthuxk-ai">AI 智能排课</button><div id="nextthuxk-ai-st" class="nx-st"></div></div></div>
          </div>
        </div>
      </div>
    </div>
  </div>
</div>
`;

// ─── Shadow DOM ───────────────────────────────────────────────
const host = document.createElement('div');
host.id = 'nextthuxk-host';
host.style.cssText = 'all:initial;position:fixed;inset:0;z-index:2147483647;pointer-events:none;font-family:-apple-system,BlinkMacSystemFont,"SF Pro Display","SF Pro Text",system-ui,sans-serif;font-size:14px;line-height:1.5;color:var(--nx-ink);';
(document.documentElement || document.body).appendChild(host);
const shadow = host.attachShadow({ mode: 'open' });
state.host = host;
state.shadow = shadow;
state.$ = id => shadow.getElementById(id);

shadow.innerHTML = '<style>' + cssText + '</style>' + HTML;
const $ = state.$;

shadow.addEventListener('click', ev => {
  const button = ev.target.closest('button.nx-vol-btn[data-target-zy]');
  if (!button) return;
  ev.stopPropagation();
  NX.handleVolunteerAdjustment(button);
}, true);

// ─── Toggle ───────────────────────────────────────────────────
function toggle(show) {
  const db = $('nextthuxk-dashboard');
  // 【教评#31冻结】教评诊断 chip 整块
//   // 教评诊断 chip：点击在控制台打全量状态（队列/缓存/预热/熔断）
//   const rTag = $('nextthuxk-rating-tag');
//   if (rTag) rTag.onclick = () => {
//     const st = NX.state;
//     console.log(NX.TAG, '[NX-rating] 诊断: SEM=' + st.SEM, '| BASE=' + st.BASE,
//       '| 熔断=' + !!st._ratingDead, '| 预热=' + (st._ratingPrimed || '未跑'),
//       '| 内存缓存=' + Object.keys(st._ratingCache || {}).length + ' 门',
//       '| 本会话已试=' + (st._ratingTried ? st._ratingTried.size : 0) + ' 门',
//       '| 队列=' + ((st._ratingQueue || []).length) + ' 门',
//       '| localStorage=' + Object.keys((() => { try { return JSON.parse(localStorage.getItem('nx_ratings_' + st.SEM) || '{}'); } catch (e) { return {}; } })()).length + ' 门');
//   };
  const btn = $('nextthuxk-launch');
  if (show) { db.classList.add('active'); btn.style.display = 'none'; host.style.pointerEvents = 'all'; }
  else {
    db.classList.remove('active');
    if (NX.isReviewBrowse() && state._loadingAll) NX.cancelServerSearch(false);
    setTimeout(() => { btn.style.display = 'flex'; }, 500);
    host.style.pointerEvents = 'none';
  }
}

// ─── 自动定位最新学期（OneTHU resolveZhjwxkSemester 同款四层探测）───
NX.detectLatestSemester = async function () {
  const candidates = [];
  const push = s => { if (NX.isValidSemester(s)) candidates.push(s); };
  // ① 当前 URL p_xnxq
  push(NX.extractLatestSemester(location.href));
  // ② 当前页面 DOM / frameset / iframe / 隐藏域 / 链接中的 p_xnxq
  try {
    document.querySelectorAll('iframe, frame, a[href*="p_xnxq"], input[name="p_xnxq"], select[name="p_xnxq"]').forEach(el => {
      push(NX.extractLatestSemester(el.getAttribute('src') || el.getAttribute('href') || el.value || ''));
      if (el.tagName === 'SELECT') {
        [...el.options].forEach(o => push(NX.extractLatestSemester(o.value || o.textContent)));
      }
      try {
        const doc = el.contentDocument;
        if (doc) {
          push(NX.extractLatestSemester(doc.location?.href || ''));
          const html = doc.documentElement?.innerHTML || '';
          if (html) push(NX.extractLatestSemester(html));
        }
      } catch (e) {}
    });
    const bodyHtml = document.documentElement?.innerHTML || '';
    if (bodyHtml) push(NX.extractLatestSemester(bodyHtml));
  } catch (e) {}
  // ③ 探测选课入口页 xklogin.do（OneTHU client.ts:218 同款；无有效候选或补强最新值）
  if (!candidates.length && state.BASE) {
    try {
      const ctrl = new AbortController();
      const t = setTimeout(() => ctrl.abort(), 4500);
      const r = await fetch(state.BASE + '/xklogin.do', { credentials: 'include', signal: ctrl.signal });
      clearTimeout(t);
      if (r.ok) {
        const html = await r.text();
        push(NX.extractLatestSemester(html));
      }
    } catch (e) { console.warn(TAG, 'xklogin semester detect skipped:', e && e.message); }
  }
  if (candidates.length) {
    candidates.sort((a, b) => NX.compareSemester(b, a));
    return candidates[0];
  }
  // ④ 日历兜底（OneTHU semesterFromDate：绝不弹 prompt 打断用户）
  return NX.semesterFromDate();
};

NX.syncSemesterSelect = function (selectedSem, detectedSem) {
  const sel = $('nextthuxk-sem');
  if (!sel) return;
  const base = detectedSem || state._detectedSem || selectedSem || NX.semesterFromDate();
  const opts = NX.buildSemesterOptions(base, selectedSem);
  sel.innerHTML = opts.map(o => '<option value="' + NX.esc(o.value) + '"' + (o.value === selectedSem ? ' selected' : '') + '>' + NX.esc(o.label) + '</option>').join('');
  if (selectedSem) sel.value = selectedSem;
};

// ─── Launch (expose globally for handlePreviewRemove) ─────────
NX.launch = async function launch() {
  if (portalHome) {
    sessionStorage.setItem(resumeKey, String(Date.now()));
    location.assign('/http/' + XK_PROXY_HOST + '/xklogin.do');
    return;
  }
  if (state.launching) {   // 并发锁：双击刷新/多入口同时触发会双倍抓取流量
    NX.showXkResult({ ok: false, msg: '正在加载中，请稍候…' });
    return;
  }
  state.launching = true;
  const FIN = () => { state.launching = false; };
  state.fetchWarn = '';     // 清空上次加载的不完整提示（本次加载结束时会按实际结果重设）
  const { fmtTime } = NX;
  toggle(true);
  // Resolve semester（OneTHU 同款自动定位最新学期，不再弹 prompt 手动输入）
  const detectedSem = await NX.detectLatestSemester().catch(() => NX.semesterFromDate());
  state._detectedSem = detectedSem;
  if (!state._semManualPick || !NX.isValidSemester(state.SEM)) NX.setSemester(detectedSem);
  const isCurrent = NX.semesterGuard();
  NX.syncSemesterSelect(state.SEM, detectedSem);
  // Resolve grade（静默读取，不弹 prompt 阻塞启动；点顶栏年级胶囊可随时修改）
  state.GRADE = (await store.get('grade')) || 0;
  state.manualEvents = (await store.get('manualEvents')) || [];
  const gradeBtn = $('nextthuxk-grade');
  if (gradeBtn) gradeBtn.textContent = state.GRADE ? ['', '大一', '大二', '大三', '大四'][state.GRADE] : '年级';
  const listEl = $('nextthuxk-list');
  listEl.innerHTML = '<div class="nx-empty"><span class="nx-spin"></span>&ensp;正在读取数据…</div>';
  try {
    const SEM0 = state.SEM;
    if (!isCurrent()) return;
    await store.set('sem', SEM0);
    await Promise.all([
      NX.loadFavorites(SEM0).catch(e => console.warn(TAG, '收藏读取失败', e)),
      NX.loadVolunteerLocks(),
    ]);
    let sd = await store.get('staticData');
    if (!isCurrent()) return;
    if (sd && sd.ver !== DATA_VER) {
      console.log(TAG, 'data version mismatch, clearing cache');
      sd = null;
      await store.set('staticData', null);
      await store.set('grade', 0);
      state.GRADE = 0;
    }
    // ── 随时查询模式（xk-1.5.1，OneTHU dev 同款架构）────────────────
    // 启动只拉核心四路（已选/课余量/候补/培养方案缓存），课程列表一律
    // 搜索时服务器随时查——绝不整库预爬（原版 320 页目录 + 220 页志愿
    // ≈ 500+ 请求已删）。staticData 只存培养方案（DATA_VER=6 起旧缓存清空）。
    state.planData = sd?.plan || [];
    listEl.innerHTML = '<div class="nx-empty"><span class="nx-spin"></span>&ensp;正在读取已选/队列…</div>';
    console.log(TAG, 'on-demand mode: fetching selected + candidates + plan');
    // 候选不再 phase 门控（OneTHU getQueueStatus 语义：独立拉取，dlSearch 拿不到
    // 走一级课表 kbSearch 兜底——「看不到队列候选」实锤：xkqkSearch 阶段探测失败
    // 时旧代码直接跳过候选拉取）
    const [selectedCourses, candCourses, planFresh, levelMap, catAttrs] = await Promise.all([
      fetchSelectedCourses().catch(e => { console.warn(TAG, 'selected:', e); return []; }),
      fetchCandidateCourses().catch(e => { console.warn(TAG, 'candidates:', e); return []; }),
      state.planData.length ? Promise.resolve(null) : fetchTrainingPlan().catch(e => { console.warn(TAG, 'plan:', e); return []; }),
      // 课程类型源（必修/限选/任选/体育）：kkxxSearch 行没有类型列，只在一级课表
      NX.fetchLevelTable().catch(e => { console.warn(TAG, 'level table:', e); return {}; }),
      // 分类 tab 属性（必修/限选，方案级小列表）——存档实证的预选权威源，
      // 优先于一级课表/培养方案回填（用户十三报：微积分全家桶全按任选算）
      NX.fetchCategoryAttrs().catch(e => { console.warn(TAG, 'category attrs:', e); return {}; }),
    ]);
    if (!isCurrent()) return;
    state.levelMap = Object.assign({}, levelMap, catAttrs);   // 分类页属性优先
    if (Object.keys(catAttrs || {}).length) console.log(TAG, 'category attrs:', Object.keys(catAttrs).length, '键');
    // 竞态修复：启动窗口内已渲染的搜索行也补上属性/志愿（此前只补池行）
    if (state._searchRows && state._searchRows.length) {
      NX.applyLevelMap(state._searchRows);
      if (state.volMap) NX.applyVolunteer(state._searchRows, state.volMap);
      NX.filterCourses();
    }
    if (!state.planData.length) state.planData = planFresh || [];
    state.candidateCourses = candCourses;
    // 默认首屏优先看「培养方案」；无培养方案数据时自动平滑退回「全部」（OneTHU Courses.tsx:688 同款）
    let activeChip = shadow.querySelector('.nx-chip.on')?.dataset.f || 'plan';
    if (!state._userPickedChip && activeChip === 'plan' && !state.planData.length) {
      shadow.querySelectorAll('.nx-chip').forEach(c => c.classList.toggle('on', c.dataset.f === 'all'));
      activeChip = 'all';
    }
    if (activeChip === 'plan' || activeChip === 'favorites') {
      // 停留在培养方案首屏时不阻塞后台暂存/概率回填（无需等待首页浏览完成）
      if (NX.finishInitialBrowse) NX.finishInitialBrowse(true);
    } else {
      NX.beginInitialBrowse();
    }
    NX.filterCourses();
    // 候补元数据回填（OneTHU 同款：按课号逐门单查一页，非全目录爬）——
    // dlSearch/kbSearch 行缺学分/容量，补齐后概率网格/余量徽章即刻可用
    if (candCourses.length) {
      listEl.innerHTML = '<div class="nx-empty"><span class="nx-spin"></span>&ensp;正在补齐候补课程信息…</div>';
      await NX.backfillCandidateMeta(candCourses).catch(e => console.warn(TAG, 'cand meta:', e));
    }
    if (!isCurrent()) return;
    // 核心池 = 已选 + 候补（预览/暂存/冲突/AI 的基础；搜索结果运行时带标记渲染）
    const pool = selectedCourses.map(c => ({ ...c, selected: true }));
    state.candidateCourses.forEach(c => {
      if (!pool.some(p => p.code === c.code && NX.normSeq(p.seq) === NX.normSeq(c.seq))) pool.push({ ...c, isCandidate: true });
    });
    await NX.knoteLoad().catch(e => console.warn(TAG, 'knote:', e));   // 课表时间持久缓存先于首渲
    if (!isCurrent()) return;
    state.allCourses = pool;
    NX.rebuildCourseMap();   // code+seq → course 索引，渲染/查询统一 O(1)
    NX.applyLevelMap(pool);  // 池行类型补齐（必修/限选 chip + 提交选课 flag 用）
    await NX.loadVolunteerMarks(pool);
    if (!isCurrent()) return;
    state.semesterLoading = false;
    // 课余量/排队：池内按需 API 同步（xkqkSearch 1 + kylSearch 逐门 + 批量排队 1，
    // 替代旧 320 页整库硬爬）；搜索结果余量由 kkxxSearch 行自带。
    // 非阻塞（OneTHU commitCore 语义：UI 先上屏，数据后到回填）——队列接口
    // 再慢/再挂也绝不挡已选/候补首屏渲染。
    (async () => {
      const qResult = await NX.fetchQueueData(pool).catch(e => { console.warn(TAG, 'queue:', e); return { map: {}, phase: false }; });
      if (!isCurrent()) return;
      state.queueDataMap = qResult.map;
      if (qResult.notice) showXkResult({ ok: false, msg: qResult.notice });
      state.isQueuePhase = qResult.phase;   // OneTHU getXkQueueData 语义：xkqkSearch gridData 有无（预选阶段候补非空不代表排队阶段——旧 || 候选兜底把预选也判成排队，志愿同步永远不跑）
      if (state.isQueuePhase) {
        // 队列阶段：池行余量合并（卡片 余X/Y 徽章、可选筛选、概率网格用）
        pool.forEach(c => {
          const q = state.queueDataMap[c.code + '_' + NX.normSeq(c.seq)];
          if (q) { c.available = q.qRemaining > 0; if (q.qRemaining > 0) c.remaining = q.qRemaining; c.capacity = q.qCapacity; }
        });
        try { NX.renderStageCart(); } catch (e) {}   // 暂存余量徽章同步点亮（预选分支有，队列分支漏——用户实锤）
      } else {
        // 非队列阶段（预选/志愿期）：池内按需志愿统计 → 概率网格数据源
        // （OneTHU dev 的 getXkVolunteer 是死码——这里真接上；池内逐门单查，
        // 绝不整库硬爬）
        try {
          // 已选课概率优先（准备阶段已选的课进入工作台即快速可算）：
          // onData 增量回调——每拉完一个院系立即合并 volMap + 全量重放 + 重渲，
          // 已选课院系在拉取队列最前（池序），卡片逐院系点亮，不再等全部
          // 院系串行扫完（10-20s+）才一次性上屏
          const vol = await NX.fetchVolunteer(pool, {
            onData: m => {
              if (!isCurrent()) return;
              state.volMap = Object.assign({}, state.volMap, m);   // 全局持久：搜索/跳转新行可取
              NX.applyVolunteer(pool, state.volMap);
              NX.renderVolunteerList();
              NX.filterCourses();
              try { NX.renderStageCart(); } catch (e) {}   // 暂存条概率同步点亮
            },
          });
          if (!isCurrent()) return;
          state.volMap = Object.assign({}, state.volMap, vol);
          NX.applyVolunteer(pool, state.volMap);
          // 已选课缺行自愈：院系页缺行/错页（070 分院视图缺行等）导致 volMap
          // 仍缺的已选课，逐课号 p_kch 定向补拉（fetchVolCourse，每课 1-2 请求）；
          // 每课号每会话只试一次——正常情况零请求，绝不整库硬爬
          if (state.isZhjwxk) {
            const tried = state._selVolTried || (state._selVolTried = {});
            const seenC = new Set();
            const missing = [];
            pool.forEach(c => {
              if (!c.code || seenC.has(c.code) || tried[c.code]) return;
              seenC.add(c.code);
              tried[c.code] = 1;
              if (!(state.volMap || {})[c.code + '_' + NX.normSeq(c.seq)]) missing.push(c.code);
            });
            if (missing.length) {
              await NX.runPool(missing, 3, async code => {
                if (!isCurrent()) return;
                try {
                  const m2 = await NX.fetchVolCourse(code);
                  if (isCurrent() && Object.keys(m2).length) {
                    state.volMap = Object.assign({}, state.volMap, m2);
                    // 全量 volMap 重放（applyVolunteer else 分支会无条件清空——
                    // 拿增量套会洗掉兄弟课序行已上屏的志愿数据，mergeServerRows 定案）
                    NX.applyVolunteer(pool.filter(x => x.code === code), state.volMap);
                  }
                } catch (e2) { console.warn(TAG, '已选课志愿定向补拉', code, e2); }
              });
              if (!isCurrent()) return;
              NX.filterCourses();
              try { NX.renderStageCart(); } catch (e) {}
              console.log(TAG, '已选课志愿缺行定向补拉:', missing.length, '课号');
            }
          }
        } catch (e) { console.warn(TAG, 'volunteer:', e); }
      }
      if (!isCurrent()) return;
      const qBtn = state.$('nextthuxk-phase-tag');
      if (qBtn) {
        if (state.isQueuePhase) { qBtn.style.display = 'inline'; qBtn.textContent = '课余量模式'; }
        else qBtn.style.display = 'none';
      }
      NX.filterCourses();
      NX.renderPreviewTT(NX.getPreviewCourses(), (state.$('nextthuxk-preview-info') || {}).textContent || '当前已选');
      NX.renderQueueSection();
      try { NX.renderStageCart(); } catch (e) {}   // 暂存条概率跟志愿数据一起到（不刷=点之前全灰无数据，点一下才绿）
    })();
    if (!isCurrent()) return;
    await store.set('staticData', { ver: DATA_VER, plan: state.planData, ts: Date.now() });
    if (!isCurrent()) return;
    renderPlan(state.planData);
    renderPreviewTT(pool.filter(c => c.selected).concat(state.candidateCourses), '当前已选');
    NX.renderQueueSection();
    await renderStageAndDrafts();
    if (!isCurrent()) return;
    // 暂存区内已是已选/候补的课刷新为整体课表正源（#46 脏时间/假冲突修复；
    // 整体课表在 fetchSelectedCourses 阶段已缓存，这里不产生新请求）
    NX.syncStageWithWholeTT().catch(e => console.warn(TAG, 'stage sync:', e));
    NX.backfillStageRows();   // 暂存行不在池（重载后池只含已选/候补）→ 概率/时间全断：此时 stageCart 才真正加载完
    NX.finishLaunch({ ts: Date.now() }, selectedCourses.length, 0, false);
    NX.filterCourses();      // 初始落点：浏览模式第 1 页（1 个请求），随时查询
  } catch (e) {
    if (isCurrent()) listEl.innerHTML = '<div class="nx-empty nx-st err">' + NX.esc(e.message) + '</div>';
  } finally { FIN(); }
  checkUpdate();
};

// ─── Launch 公共收尾（缓存路径与全量路径复用） ───────────────
// 暂存/草稿行按需补拉：不在池的课（重载后池只含已选/候补）→ 概率/时间/余量
// 全断。草稿专属课走暂存同款取数链路（用户定案）：补拉落池后 stageProbHtml
// 三层兜底与预览池行合成兜底点亮「余X/Y」。必须在 renderStageAndDrafts 之后
// 调用（stageCart/savedDrafts 那时才从 storage 加载完）。
NX.backfillStageRows = function () {
  const seen = new Set();
  const stageMiss = [];
  (state.stageCart || []).concat((state.savedDrafts || []).flatMap(d => d.courses || []))
    .forEach(s => {
      if (!s.code) return;
      const k = s.code + '_' + NX.normSeq(s.seq || '0');
      if (seen.has(k)) return;   // 同课多草稿/暂存只拉一次
      seen.add(k);
      if (!state.allCourses.some(ac => ac.code === s.code && NX.normSeq(ac.seq || '0') === NX.normSeq(s.seq || '0'))) stageMiss.push(s);
    });
  if (!stageMiss.length) return;
  (async () => {
    if (NX.waitInitialBrowse) await NX.waitInitialBrowse();
    for (let i = 0; i < stageMiss.length; i += 5) {
      await Promise.all(stageMiss.slice(i, i + 5).map(async s => {
        try {
          let rows = (await NX.serverSearch({ kch: s.code }).catch(() => ({}))).rows || [];
          if (!rows.length && s.name) rows = (await NX.serverSearch({ kcm: s.name }).catch(() => ({}))).rows || [];
          // 必须抓暂存课序号的那一行（航空体育（男）有 3 个课序，抓错行=志愿
          // 多段不盲配=永远无数据，用户点一下搜索把对号行带进来才绿）
          // 全量合并该课号的行（旧版兜底挑第一行：10680101 首页=刘烨行，池内
          // 假唯一 → courseForStage 唯一兜底错标 9% + 关死自动回填，#33 实锤）。
          // 暂存课序不在首页也没关系——courseForStage 教师仲裁 + backfillStageProbs
          // 全量爬取会补齐；volMap 照常对池内同号行整批套用
          const mine = rows.filter(r => r.code === s.code);
          if (mine.length) {
            NX.mergeServerRows(mine);
            const same = state.allCourses.filter(x => x.code === s.code);
            if (state.volMap) NX.applyVolunteer(same, state.volMap);   // volMap 已到就立即套（不等下次渲染）
          }
        } catch (e) { console.warn(TAG, '暂存/草稿行补拉:', s.code, e); }
      }));
    }
    state.selVersion = (state.selVersion || 0) + 1;
    NX.rebuildCourseMap();
    try { NX.renderStageCart(); } catch (e) {}
    try { NX.renderDrafts(); } catch (e) {}   // 草稿行已选/排队徽章 + 余量随落池点亮
    try { NX.filterCourses(); } catch (e) {}
    try {
      if (state.previewMode === 'stage' || state.previewMode === 'draft') NX.renderPreviewTT(NX.getPreviewCourses(), (state.$('nextthuxk-preview-info') || {}).textContent || '');   // 保留 label 重渲（state.js 同款模式）
    } catch (e) {}
    console.log(TAG, '暂存/草稿行补拉完成:', stageMiss.length, '门');
  })();
};

async function renderStageAndDrafts() {
  state.stageCart = (await store.get('stageCart')) || [];
  state.savedDrafts = (await store.get('drafts')) || [];
  let migrated = false;
  state.stageCart.forEach(c => {
    if (!c.baseFlag) { const ac = state.allCourses.find(x => x.code === c.code); c.baseFlag = ac ? baseFlag(ac) : 'rx'; migrated = true; }
  });
  state.savedDrafts.forEach(d => d.courses.forEach(c => {
    if (!c.baseFlag) { const ac = state.allCourses.find(x => x.code === c.code); c.baseFlag = ac ? baseFlag(ac) : 'rx'; migrated = true; }
  }));
  if (NX.normalizeDraftRanks(state.stageCart)) migrated = true;
  for (const draft of state.savedDrafts) {
    if (NX.normalizeDraftRanks(draft.courses)) migrated = true;
  }
  // 学分规则迁移：本校课快照学分全量重算为课号末位（外校课保留旧值）
  if (NX.migrateStageCredits(state.stageCart, state.savedDrafts)) migrated = true;
  if (migrated) { store.set('stageCart', state.stageCart); store.set('drafts', state.savedDrafts); }
  renderStageCart();
  renderDrafts();
}

NX.finishLaunch = function (sd, selCount, volTs, volRefreshed) {
  const { fmtTime } = NX;
  const $ = state.$;
  const cacheEl = $('nextthuxk-cache-info');
  if (cacheEl) NX.renderCacheInfo(selCount);
  NX.startVolAutoSync();   // 志愿/余量定时自动同步（按钮已删，顶栏提示下次时间）
  store.get('config').then(cfg => {
    if (cfg) {
      if (cfg.apiFormat && $('nextthuxk-ai-format')) $('nextthuxk-ai-format').value = NX.normAiFormat(cfg.apiFormat);
      if (cfg.apiUrlMode && $('nextthuxk-ai-url-mode')) $('nextthuxk-ai-url-mode').value = NX.normAiUrlMode(cfg.apiUrlMode);
      if (cfg.api && $('nextthuxk-api')) $('nextthuxk-api').value = cfg.api;
      if (cfg.model && $('nextthuxk-model')) $('nextthuxk-model').value = cfg.model;
      if (cfg.token && $('nextthuxk-token')) $('nextthuxk-token').value = cfg.token;
      if (cfg.pref && $('nextthuxk-pref')) $('nextthuxk-pref').value = cfg.pref;
    }
    if (NX.syncAiConfigUi) NX.syncAiConfigUi();
  });
  console.log(TAG, 'on-demand launch done:', selCount, 'selected,', state.candidateCourses.length, 'candidates,', state.isQueuePhase ? 'queue phase' : 'browse mode');
  // 已选课时间回填（外校课时间在说明列——OneTHU backfillSelTimes 同款，后台静默）
  if (NX.backfillSelTimes) NX.backfillSelTimes().catch(e => console.warn(TAG, '已选时间回填失败:', e));
  if (state.fetchWarn) { showXkResult({ ok: false, msg: state.fetchWarn }); state.fetchWarn = ''; }
  const phaseTag = $('nextthuxk-phase-tag');
  if (phaseTag) {
    if (state.isQueuePhase) { phaseTag.style.display = 'inline'; phaseTag.textContent = '课余量模式'; }
    else { phaseTag.style.display = 'none'; }
  }
  // ─── THU选课社区评价：SWR 加载索引 → 匹配挂载徽章（fail-soft）───
  if (NX.tbState.ready) NX.tbAttach(state.allCourses);
  else if (!NX.tbState.failed) void NX.tbEnsureIndex();
};

// ─── 顶栏缓存信息（含下次志愿同步时间提示）─────────────────────
NX.renderCacheInfo = function (selCount) {
  const cacheEl = state.$('nextthuxk-cache-info');
  if (!cacheEl) return;
  const next = state._nextVolSyncAt ? ' · 志愿按教务检查点(8/12/16/20点)同步，下次 ' + NX.fmtTime(new Date(state._nextVolSyncAt)) : '';
  cacheEl.innerHTML = (state.isQueuePhase
    ? '课余量池内同步 ' + Object.keys(state.queueDataMap).length + ' 门 · 候补 ' + state.candidateCourses.length + ' 门 · 随时查询'
    : '随时查询模式 · 已选 ' + (selCount || state.allCourses.filter(c => c.selected).length) + ' 门 · 候补 ' + state.candidateCourses.length + ' 门') + next;
  if (NX.updateStudioStats) NX.updateStudioStats();
};

// 志愿/余量按教务固定检查点自动同步（插件本源，v1.5.0 update.js volNeedsRefresh 同款：
// 每日 8/12/16/20 点）。按钮已删，顶栏提示下次检查点时间；到点自动同步。
NX.VOL_CHECKPOINTS = [8, 12, 16, 20];
NX.volNeedsRefresh = function (ts) {   // v1.5.0 原样移植
  if (!ts) return true;
  const now = new Date();
  let lastUpdate = new Date(now);
  lastUpdate.setHours(NX.VOL_CHECKPOINTS[0], 0, 0, 0);
  for (let i = NX.VOL_CHECKPOINTS.length - 1; i >= 0; i--) {
    const t = new Date(now);
    t.setHours(NX.VOL_CHECKPOINTS[i], 0, 0, 0);
    if (now >= t) { lastUpdate = t; break; }
    if (i === 0) {
      lastUpdate = new Date(now);
      lastUpdate.setDate(lastUpdate.getDate() - 1);
      lastUpdate.setHours(NX.VOL_CHECKPOINTS[NX.VOL_CHECKPOINTS.length - 1], 0, 0, 0);
    }
  }
  return ts < lastUpdate.getTime();
};
NX.nextVolCheckpoint = function (now) {
  const d = new Date(now);
  for (const h of NX.VOL_CHECKPOINTS) {
    const t = new Date(d);
    t.setHours(h, 0, 0, 0);
    if (t > d) return t;
  }
  const t = new Date(d);
  t.setDate(t.getDate() + 1);
  t.setHours(NX.VOL_CHECKPOINTS[0], 0, 0, 0);
  return t;
};
NX.startVolAutoSync = function () {
  if (state._volSyncStarted) return;
  state._volSyncStarted = true;
  const schedule = () => {
    const next = NX.nextVolCheckpoint(Date.now());
    state._nextVolSyncAt = next.getTime();
    NX.renderCacheInfo();
    state._volSyncT = setTimeout(async () => {
      try { await NX.syncQueueAndVol(); } catch (e) { console.warn(TAG, '志愿检查点同步:', e); }
      state._lastVolSyncAt = Date.now();
      schedule();
    }, Math.max(1000, next.getTime() - Date.now()));
  };
  schedule();
};

// ─── Event Bindings ───────────────────────────────────────────
NX.browser.storage.onChanged?.addListener(NX.favoriteStorageChanged);
NX.browser.storage.onChanged?.addListener(NX.volunteerLocksChanged);
NX.refreshFavoriteControls = function () {
  if (shadow.querySelector('.nx-chip.on')?.dataset.f === 'favorites') { filterCourses(); return; }
  shadow.querySelectorAll('.nx-favorite').forEach(btn => {
    const saved = state.favorites.has(NX.favoriteKey(btn.closest('.nx-card').dataset));
    btn.setAttribute('aria-pressed', String(saved));
    btn.textContent = saved ? '★ 已收藏' : '☆ 收藏';
  });
};
$('nx-pv-mark').onclick = $('nx-vol-mark').onclick = NX.showVolunteerMarks;
$('nextthuxk-launch').onclick = NX.launch;
$('nextthuxk-exit').onclick = () => toggle(false);

// 筛选栏折叠（OneTHU Courses.tsx 同款：分类 chips 常显，「更多筛选」展开 3 列高级筛选网格）
{
  const ft = $('nx-filter-toggle'), fb = $('nx-filter-body');
  const countActiveFilters = () => Number(NX.weekdayFilter().days.length > 0) + [
    'nx-filter-dept', 'nx-filter-conflict', 'nx-filter-credits', 'nx-filter-period',
    'nx-filter-review-count', 'nx-filter-review-rating', 'nx-sort-by', 'nx-filter-tongshi', 'nx-filter-feature',
    'nx-filter-grade-filter', 'nx-filter-bksrem', 'nx-filter-yjsrem', 'nx-filter-xknote',
  ].filter(id => ($(id)?.value || '').trim()).length;
  const syncToggleLabel = open => {
    const n = countActiveFilters();
    ft.textContent = '更多筛选' + (n ? ' · ' + n : '');
    ft.classList.toggle('is-open', open || n > 0);
    ft.setAttribute('aria-expanded', open ? 'true' : 'false');
  };
  NX.updateFilterBadge = () => syncToggleLabel(fb.style.display !== 'none');
  const apply = open => {
    fb.style.display = open ? 'block' : 'none';
    syncToggleLabel(open);
    store.set('filtersOpen', open);
  };
  store.get('filtersOpen').then(v => apply(!!v)).catch(() => apply(false));
  ft.onclick = () => apply(fb.style.display === 'none');
}

NX.syncQueueAndVol = async function () {
  const qResult = await NX.fetchQueueData(state.allCourses);
  state.queueDataMap = qResult.map;
  if (qResult.notice) showXkResult({ ok: false, msg: qResult.notice });
  state.isQueuePhase = qResult.phase;   // OneTHU getXkQueueData 语义：xkqkSearch gridData 有无（预选阶段候补非空不代表排队阶段——旧 || 候选兜底把预选也判成排队，志愿同步永远不跑）
  state.candidateCourses = await NX.fetchCandidateCourses();
  if (state.candidateCourses.length) await NX.backfillCandidateMeta(state.candidateCourses).catch(e => console.warn(TAG, 'cand meta:', e));
  const candKeys = new Set(state.candidateCourses.map(c => c.code + '_' + String(c.seq || '0')));
  state.allCourses.forEach(c => { c.isCandidate = candKeys.has(c.code + '_' + String(c.seq || '0')); });
  // 新候选入池（kbSearch 兜底来的不在池里——不入池则队列 chip 可见性断）
  state.candidateCourses.forEach(c => {
    if (!state.allCourses.some(ac => ac.code === c.code && NX.normSeq(ac.seq || '0') === NX.normSeq(c.seq || '0'))) state.allCourses.push({ ...c, isCandidate: true });
  });
  // 池行余量合并（同 launch）
  state.allCourses.forEach(c => {
    const q = state.queueDataMap[c.code + '_' + NX.normSeq(c.seq)];
    if (q) { c.available = q.qRemaining > 0; if (q.qRemaining > 0) c.remaining = q.qRemaining; c.capacity = q.qCapacity; }
  });
  state.selVersion = (state.selVersion || 0) + 1;   // 预览缓存失效（候选集变了）
  NX.rebuildCourseMap();
  filterCourses();
  try { NX.renderStageCart(); } catch (e) {}   // 暂存条余量/概率随队列同步刷新
  NX.renderQueueSection();
  renderPreviewTT(NX.getPreviewCourses(), '当前已选');
  NX.renderCacheInfo();
};
const updateSearchInput = NX.debounce(function () {
  if (state._searchComposing) return;
  try { if (NX.suggestUpdate) NX.suggestUpdate(); } catch (e) {}
  filterCourses();
}, 120);
NX.cancelSearchInput = function () {
  updateSearchInput.cancel();
  NX.cancelServerSearch();
  state._searchComposing = false;
  state._jumpCode = null;
  state._jumpAutoAll = false;
  clearTimeout(NX._sgBlurT);
  try { NX.suggestHide && NX.suggestHide(); } catch (e) {}
};
$('nextthuxk-search').oninput = function (e) {
  const composing = state._searchComposing || !!e?.isComposing;
  NX.cancelSearchInput();
  state._searchComposing = composing;
  state._browsePage = 1;
  NX.updateSearchClear();
  if (composing) return;
  if (!this.value.trim()) {
    filterCourses();
    NX.scheduleServerSearch(true);
    return;
  }
  updateSearchInput();
};
$('nextthuxk-search').addEventListener('compositionstart', function () {
  NX.cancelSearchInput();
  state._searchComposing = true;
});
$('nextthuxk-search').addEventListener('compositionend', function () {
  state._searchComposing = false;
  this.oninput();
});
$('nextthuxk-search').addEventListener('keydown', function (e) {
  if (state._searchComposing || e.isComposing || e.keyCode === 229) return;
  try {
    if (NX.suggestKey && NX.suggestKey(e)) { e.stopPropagation(); return; }
  } catch (err) {}
  // 回车立即查询（跳过 500ms 防抖，OneTHU 同款显式提交语义）
  if (e.key === 'Enter') {
    e.preventDefault();
    NX.cancelSearchInput();
    try { NX.filterCourses(); NX.scheduleServerSearch(true); } catch (err) {}
  }
});
$('nextthuxk-search').addEventListener('blur', function () {
  // 稍作延迟以便点击联想行时先触发 click（面板 pointerdown 已 preventDefault 保焦）
  clearTimeout(NX._sgBlurT);
  NX._sgBlurT = setTimeout(() => { try { NX.suggestHide && NX.suggestHide(); } catch (e) {} }, 150);
});
$('nextthuxk-search-clear').onclick = () => {
  NX.cancelSearchInput();
  $('nextthuxk-search').value = '';
  state._browsePage = 1;
  filterCourses();
  NX.scheduleServerSearch(true);
  $('nextthuxk-search').focus();
};
$('nx-filter-credits').onchange = () => { NX.updateFilterBadge && NX.updateFilterBadge(); filterCourses(); };
const onFilterChanged = () => {
  // 在培养方案页激活服务端高级筛选时，自动切到「全部」展示筛选结果（OneTHU Courses.tsx:695 同款）
  const activeChip = shadow.querySelector('.nx-chip.on')?.dataset.f;
  const hasWeekdays = NX.weekdayFilter().days.length > 0;
  const hasServerFilter = ['nx-filter-dept', 'nx-filter-tongshi', 'nx-filter-feature', 'nx-filter-grade-filter', 'nx-filter-period', 'nx-filter-bksrem', 'nx-filter-yjsrem']
    .some(id => ($(id)?.value || '').trim());
  const hasReviewFilter = $('nx-filter-review-count').value || $('nx-filter-review-rating').value;
  if (activeChip === 'plan' && (hasServerFilter || hasWeekdays || hasReviewFilter)) {
    state._userPickedChip = true;
    shadow.querySelectorAll('.nx-chip').forEach(c => c.classList.toggle('on', c.dataset.f === 'all'));
  }
  $('nx-filter-day-clear').disabled = !hasWeekdays;
  NX.updateFilterBadge && NX.updateFilterBadge();
  filterCourses();
};
$('nx-filter-weekdays').onchange = () => {
  state._browsePage = 1;
  state._uiPage = 1;
  onFilterChanged();
};
$('nx-filter-day-clear').onclick = () => {
  $('nx-filter-weekdays').querySelectorAll('input:checked').forEach(input => { input.checked = false; });
  $('nx-filter-weekdays').onchange();
};
$('nx-filter-period').onchange = onFilterChanged;
$('nx-filter-dept').onchange = onFilterChanged;
$('nx-filter-conflict').onchange = onFilterChanged;
$('nx-filter-review-count').onchange = onFilterChanged;
$('nx-filter-review-rating').onchange = onFilterChanged;
$('nx-sort-by').onchange = onFilterChanged;
$('nx-filter-tongshi').onchange = onFilterChanged;
$('nx-filter-feature').onchange = onFilterChanged;
$('nx-filter-grade-filter').onchange = onFilterChanged;
$('nx-filter-bksrem').onchange = onFilterChanged;
$('nx-filter-yjsrem').onchange = onFilterChanged;
$('nx-filter-xknote').oninput = NX.debounce(onFilterChanged, 120);
$('nextthuxk-sem').onchange = async function () {
  const s = (this.value || '').trim();
  if (!s || s === state.SEM) return;
  state._semManualPick = true;
  NX.setSemester(s);
  const isCurrent = NX.semesterGuard();
  NX.hideXkResult();
  NX.renderVolunteerList();
  state._searchRows = null;
  state._serverSig = null;
  state._browsePage = 1;
  state.volMap = null;
  await store.set('staticData', null);
  // 等待进行中的旧 launch 结束（其会在 SEM 已变时弃写缓存），再以新学期重启
  while (isCurrent() && state.launching) await new Promise(r => setTimeout(r, 200));
  if (isCurrent()) NX.launch();
};
$('nextthuxk-grade').onclick = async () => {
  const g = prompt('修改年级（仅影响 AI 对体育课的推荐，不影响其他功能）\n\n1=大一 2=大二 3=大三 4=大四：', String(state.GRADE));
  if (g) {
    state.GRADE = Math.max(1, Math.min(4, parseInt(g) || 3));
    await store.set('grade', state.GRADE);
    $('nextthuxk-grade').textContent = ['', '大一', '大二', '大三', '大四'][state.GRADE];
  }
};
$('nextthuxk-check-update').onclick = async () => {
  await store.set('lastUpdateCheck', 0);
  const btn = $('nextthuxk-check-update');
  btn.textContent = '检查中…';
  btn.disabled = true;
  await checkUpdate();
  btn.textContent = '检查更新';
  btn.disabled = false;
  if (!$('nextthuxk-update-banner') && !$('nextthuxk-danger-banner')) {
    const toast = document.createElement('div');
    toast.id = 'nextthuxk-update-banner';
    toast.innerHTML = '<div class="nx-lg-banner"><span>当前已是最新版本 <b style="color:var(--nx-green)">' + NX.esc(NX.BUILD) + '</b></span><button onclick="this.closest(\'#nextthuxk-update-banner\').remove()" style="background:none;border:none;color:inherit;cursor:pointer;font-size:15px;">✕</button></div>';
    $('nextthuxk-dashboard')?.prepend(toast);
  }
};
shadow.querySelectorAll('.nx-chip').forEach(chip => {
  chip.onclick = () => {
    state._userPickedChip = true;
    shadow.querySelectorAll('.nx-chip').forEach(c => c.classList.remove('on'));
    chip.classList.add('on');
    if (chip.dataset.f === 'favorites') {
      NX.cancelServerSearch(false);
      NX.finishInitialBrowse(true);
      state.activeGroup = null;
    }
    filterCourses();
  };
});
// ─── OneTHU Studio Stats, Resizable Two-Column Split & Right Tabs ───
NX.updateStudioStats = function () {
  const sel = (state.allCourses || []).filter(c => c.selected);
  const selCr = sel.reduce((s, c) => s + (Number(c.credits) || 0), 0);
  const selPill = $('nx-stat-selected');
  if (selPill) selPill.textContent = '已选 ' + sel.length + ' 门 · ' + selCr + ' 学分';

  const planPill = $('nx-stat-plan');
  if (planPill) {
    if ((state.planData || []).length > 0 && NX.checkPlanCoverage) {
      const cov = NX.checkPlanCoverage();
      const totalCr = cov.reduce((s, c) => s + (Number(c.credits) || 0), 0);
      const covCr = cov.filter(c => c.covered).reduce((s, c) => s + (Number(c.credits) || 0), 0);
      planPill.textContent = '培养方案 ' + covCr + '/' + totalCr + ' 学分';
      planPill.style.display = '';
    } else {
      planPill.style.display = 'none';
    }
  }

  const stageLen = (state.stageCart || []).length;
  const draftLen = (state.savedDrafts || []).length;
  const stagePill = $('nx-stat-stage');
  if (stagePill) {
    stagePill.textContent = '暂存 ' + stageLen + ' 门 · 草稿 ' + draftLen + ' 份';
    stagePill.classList.toggle('is-accent', stageLen > 0);
  }

  const pvDraftBtn = $('nx-pv-mode-draft');
  if (pvDraftBtn) {
    pvDraftBtn.style.display = draftLen > 0 ? '' : 'none';
    pvDraftBtn.textContent = '草稿 (' + draftLen + ')';
  }
};

if ($('nx-stat-selected')) {
  $('nx-stat-selected').onclick = () => {
    const ch = shadow.querySelector('.nx-chip[data-f="selected"]');
    if (ch) ch.click();
  };
}
if ($('nx-stat-plan')) {
  $('nx-stat-plan').onclick = () => {
    const ch = shadow.querySelector('.nx-chip[data-f="plan"]');
    if (ch) ch.click();
  };
}
if ($('nx-stat-stage')) {
  $('nx-stat-stage').onclick = () => NX.switchRightTab('stage');
}

// Resizable vertical divider (OneTHU Courses.tsx 42% / 58% default)
{
  const mainEl = $('nx-two-col');
  const leftEl = $('nx-left-col');
  const divEl = $('nx-col-divider');
  let splitPct = 42;
  try {
    const saved = Number(localStorage.getItem('nextthuxk.split.v1'));
    if (Number.isFinite(saved) && saved >= 24 && saved <= 70) splitPct = saved;
  } catch (e) {}
  const applySplit = pct => {
    splitPct = Math.min(70, Math.max(24, pct));
    if (leftEl) leftEl.style.flexBasis = splitPct.toFixed(1) + '%';
    try { localStorage.setItem('nextthuxk.split.v1', splitPct.toFixed(1)); } catch (e) {}
  };
  applySplit(splitPct);
  if (divEl && mainEl) {
    let dragging = false;
    divEl.addEventListener('pointerdown', e => {
      e.preventDefault();
      dragging = true;
      divEl.classList.add('is-dragging');
      divEl.setPointerCapture && divEl.setPointerCapture(e.pointerId);
    });
    divEl.addEventListener('pointermove', e => {
      if (!dragging) return;
      const rect = mainEl.getBoundingClientRect();
      if (!rect || rect.width < 320) return;
      applySplit(((e.clientX - rect.left) / rect.width) * 100);
    });
    const endDrag = () => {
      if (!dragging) return;
      dragging = false;
      divEl.classList.remove('is-dragging');
    };
    divEl.addEventListener('pointerup', endDrag);
    divEl.addEventListener('pointercancel', endDrag);
    divEl.addEventListener('dblclick', () => applySplit(42));
  }
}

NX.switchRightTab = function (tab) {
  if (tab === 'plan') {
    const ch = shadow.querySelector('.nx-chip[data-f="plan"]');
    if (ch) ch.click();
    return;
  }
  const valid = ['preview', 'volunteer', 'stage', 'drafts', 'ai'].includes(tab) ? tab : 'preview';
  state.rightTab = valid;
  shadow.querySelectorAll('.nx-rtab').forEach(btn => {
    const on = btn.dataset.rtab === valid;
    btn.classList.toggle('active', on);
    btn.setAttribute('aria-selected', on ? 'true' : 'false');
  });
  shadow.querySelectorAll('.nx-rtab-pane').forEach(pane => {
    pane.classList.toggle('active', pane.dataset.rtabPane === valid);
  });
  if (valid === 'volunteer') NX.renderVolunteerList();
};
shadow.querySelectorAll('.nx-rtab').forEach(btn => {
  btn.onclick = () => NX.switchRightTab(btn.dataset.rtab);
});

// Preview mode segmented switch (当前已选 | 预览暂存 | 草稿)
const hideWeekends = $('nx-pv-hide-weekends');
try { hideWeekends.checked = localStorage.getItem('nextthuxk:hideWeekends') === 'true'; } catch (e) {}
hideWeekends.addEventListener('change', () => {
  try { localStorage.setItem('nextthuxk:hideWeekends', String(hideWeekends.checked)); } catch (e) {}
});
if ($('nx-pv-mode-selected')) {
  $('nx-pv-mode-selected').onclick = () => {
    renderPreviewTT(
      state.allCourses.filter(c => c.selected).concat(state.candidateCourses.filter(cc => !state.allCourses.some(ac => ac.selected && ac.code === cc.code))),
      '当前已选'
    );
  };
}
if ($('nx-pv-mode-stage')) {
  $('nx-pv-mode-stage').onclick = () => {
    if (!state.stageCart.length) {
      state.previewMode = 'stage';
      renderPreviewTT([], '暂存区预览');
      return;
    }
    state.previewMode = 'stage';
    renderPreviewTT(state.stageCart, '暂存区预览');
  };
}
if ($('nx-pv-mode-draft')) {
  $('nx-pv-mode-draft').onclick = () => {
    const drafts = state.savedDrafts || [];
    if (!drafts.length) return;
    const idx = (state.previewDraftIdx >= 0 && state.previewDraftIdx < drafts.length) ? state.previewDraftIdx : 0;
    state.previewDraftIdx = idx;
    state.previewMode = 'draft';
    renderPreviewTT(drafts[idx].courses || [], '草稿「' + drafts[idx].name + '」预览');
  };
}
if ($('nx-draft-save-cur')) {
  $('nx-draft-save-cur').onclick = NX.saveSelectedAsDraft;
}

const applyTheme = theme => {
  const isDark = theme === 'dark';
  const inner = $('nextthuxk-inner');
  if (inner) inner.dataset.theme = isDark ? 'dark' : 'light';
  const tb = $('nextthuxk-theme');
  if (tb) tb.textContent = isDark ? '深色' : '浅色';
};
try { applyTheme(localStorage.getItem('nextthuxk:theme') || 'light'); } catch (e) {}
if ($('nextthuxk-theme')) {
  $('nextthuxk-theme').onclick = () => {
    const cur = $('nextthuxk-inner')?.dataset.theme === 'dark' ? 'dark' : 'light';
    const next = cur === 'dark' ? 'light' : 'dark';
    applyTheme(next);
    try { localStorage.setItem('nextthuxk:theme', next); } catch (e) {}
  };
}

// ─── AI Config Live Preview & Auto-Save ──────────────────────
['nextthuxk-ai-format', 'nextthuxk-ai-url-mode'].forEach(id => {
  const el = $(id);
  if (el) el.onchange = () => { NX.syncAiConfigUi && NX.syncAiConfigUi(); NX.saveAiConfig && NX.saveAiConfig(); };
});
['nextthuxk-api', 'nextthuxk-model', 'nextthuxk-token', 'nextthuxk-pref'].forEach(id => {
  const el = $(id);
  if (!el) return;
  el.addEventListener('input', () => { if (id === 'nextthuxk-api' && NX.syncAiConfigUi) NX.syncAiConfigUi(); });
  el.addEventListener('change', () => { NX.syncAiConfigUi && NX.syncAiConfigUi(); NX.saveAiConfig && NX.saveAiConfig(); });
});
if (NX.syncAiConfigUi) NX.syncAiConfigUi();

$('nextthuxk-ai').onclick = NX.callAI;
$('nextthuxk-ai-search').onclick = NX.aiSearch;
$('nextthuxk-save-draft').onclick = NX.saveDraft;
$('nextthuxk-save-selected').onclick = NX.saveSelectedAsDraft;
$('nextthuxk-export').onclick = NX.exportStageCart;
$('nextthuxk-preview-stage').onclick = () => {
  if (!state.stageCart.length) { showXkResult({ ok: false, msg: '暂存区没有课程' }); return; }
  state.previewMode = 'stage';
  renderPreviewTT(state.stageCart, '暂存区预览');
  NX.switchRightTab('preview');
};
$('nextthuxk-add-manual').onclick = NX.showManualEventModal;
$('nextthuxk-import').onclick = () => {
  const area = $('nextthuxk-import-area');
  if (area) area.style.display = area.style.display === 'none' ? 'block' : 'none';
};
$('nextthuxk-import-confirm').onclick = () => {
  const data = $('nextthuxk-import-data')?.value;
  if (!data) return;
  NX.importToStage(data);
  $('nextthuxk-import-area').style.display = 'none';
  $('nextthuxk-import-data').value = '';
};
$('nextthuxk-import-cancel').onclick = () => {
  $('nextthuxk-import-area').style.display = 'none';
};
$('nextthuxk-preview-reset').onclick = () => {
  renderPreviewTT(
    state.allCourses.filter(c => c.selected).concat(state.candidateCourses.filter(cc => !state.allCourses.some(ac => ac.selected && ac.code === cc.code))),
    '当前已选'
  );
};
// Modal close
$('nextthuxk-modal-close').onclick = () => $('nextthuxk-modal').classList.remove('show');
$('nextthuxk-modal').onclick = e => { if (e.target === $('nextthuxk-modal')) $('nextthuxk-modal').classList.remove('show'); };
_browser.runtime.onMessage.addListener(msg => {
  if (msg.action === 'nextthuxk-toggle') NX.launch();
});

// 在统一认证返回的选课主页接续本标签页的启动操作。
if (state.isWebvpn && state.isZhjwxk && location.pathname.endsWith('/xkBks.vxkBksXkbBs.do')
    && new URLSearchParams(location.search).get('m') === 'main') {
  const openedAt = Number(sessionStorage.getItem(resumeKey));
  sessionStorage.removeItem(resumeKey);
  if (openedAt > 0 && Date.now() - openedAt < 10 * 60 * 1000) NX.launch();
}

console.log(TAG, 'ready');
})();
