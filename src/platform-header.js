import { getPlatformUser } from './platform-user.js';
import './platform-header.css';
import './lingshu-brand.css';
import { lingshuLogoUrl } from './lingshu-logo.js';

const searchIcon = '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.4-3.4"/></svg>';
const bellIcon = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9"/><path d="M10 21h4"/></svg>';
const chevronIcon = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg>';

function updateUser(header, user = getPlatformUser()) {
  header.querySelector('[data-user-avatar]').textContent = user.avatarText || user.displayName?.slice(0, 1) || '访';
  header.querySelector('[data-user-name]').textContent = user.displayName || '未登录';
  header.querySelector('[data-user-role]').textContent = user.roleName || '登录后访问';
  header.querySelector('[data-user-trigger]').dataset.authenticated = String(Boolean(user.authenticated));
  const identity=(user.displayName||'未登录')+' · '+(user.roleName||'登录后访问');
  header.querySelector('[data-user-trigger]').title=identity;
  header.querySelector('[data-user-trigger]').setAttribute('aria-description',identity+'。打开用户菜单查看完整身份。');
}

function createPlatformHeader(admin) {
  const header = document.createElement('header');
  header.className = 'global-platform-header';
  header.dataset.platformHeader = 'true';
  header.innerHTML = `
    <button class="qiyan-header-brand" type="button" aria-label="返回灵枢心域首页">
      <span class="lingshu-brand-icon brand-logo-tone"><img src="${lingshuLogoUrl}" width="66" height="67" alt=""/></span><span class="lingshu-brand-copy"><b>灵枢心域</b><small>针灸防治情志病AI科研空间</small></span>
    </button>
    <button class="qiyan-header-search" type="button" aria-label="打开全局搜索">
      ${searchIcon}<span>搜索课题、文献、研究问题或数据...</span>
    </button>
    <button class="qiyan-header-notification" type="button" aria-label="通知中心">
      ${bellIcon}<i aria-hidden="true"></i>
    </button>
    <span class="qiyan-header-separator" aria-hidden="true"></span>
    <button class="qiyan-user-trigger" data-user-trigger type="button" aria-label="打开用户菜单" aria-expanded="false">
      <span class="qiyan-user-avatar" data-user-avatar></span>
      <span class="qiyan-user-copy"><b data-user-name></b><small data-user-role></small></span>
      ${chevronIcon}
    </button>
  `;

  if (admin) {
    header.dataset.tokenManagement = 'true';
    const search = header.querySelector('.qiyan-header-search');
    search.setAttribute('aria-label', '搜索租户');
    search.querySelector('span').textContent = '搜索租户名称或编号';
    search.addEventListener('click', admin.onSearch);
    const bell = header.querySelector('.qiyan-header-notification');
    bell.setAttribute('aria-label', '待对账');
    if (!admin.pending) bell.querySelector('i').remove();
    bell.addEventListener('click', admin.onPending);
    const trigger = header.querySelector('[data-user-trigger]');
    trigger.addEventListener('click', admin.onUser);
    updateUser(header, {displayName:admin.name,roleName:'平台管理员',authenticated:true});
    trigger.setAttribute('aria-label', admin.name + ' · 平台管理员 · 打开用户菜单');
    header.querySelector('.qiyan-header-brand').addEventListener('click', admin.onHome);
    header.querySelector('.qiyan-header-brand').setAttribute('aria-label','返回租户额度');
    return header;
  }

  header.querySelector('.qiyan-header-brand').addEventListener('click', () => {
    window.location.assign('/pages/p002/#home');
  });
  header.querySelector('.qiyan-header-search').addEventListener('click', () => {
    window.dispatchEvent(new CustomEvent('qiyan:search-open'));
  });
  header.querySelector('.qiyan-header-notification').addEventListener('click', () => {
    window.dispatchEvent(new CustomEvent('qiyan:notifications-open'));
  });
  header.querySelector('.qiyan-user-trigger').addEventListener('click', () => {
    window.dispatchEvent(new CustomEvent('qiyan:user-menu-open', { detail: getPlatformUser() }));
  });

  updateUser(header);
  return header;
}

export function createTokenManagementHeader(admin) {
  return createPlatformHeader(admin);
}

function findExistingHeader() {
  return document.querySelector([
    '[data-platform-header-slot]',
    '#root > header',
    '#root > .platform-app > header',
    '#root > div > header.platform-header',
    'header.topbar',
    'header.top',
  ].join(', '));
}

export function mountPlatformHeader(pageId) {
  document.body.dataset.platformPage = pageId || '';
  document.body.dataset.platformHeader = 'true';

  const mounted = document.querySelector('.global-platform-header');
  if (mounted) {
    updateUser(mounted);
    return mounted;
  }

  const header = createPlatformHeader();
  const existing = findExistingHeader();
  if (existing) {
    // React owns the empty container; this module owns only its contents.
    if (existing.dataset.platformReactSlot === 'true') existing.append(header);
    else existing.replaceWith(header);
  } else {
    const host = document.querySelector('#root > .platform-app') || document.getElementById('root');
    host?.prepend(header);
  }

  document.querySelectorAll('.side > .brand').forEach((brand) => brand.remove());
  return header;
}

window.addEventListener('qiyan:user-change', (event) => {
  const header = document.querySelector('.global-platform-header');
  if (header && !header.dataset.tokenManagement) updateUser(header, event.detail);
});
