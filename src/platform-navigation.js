import {buildPageRoute,readContext} from './route-context.js';
import pageManifest from '../platform-pages.json';

export const pageRoutes = Object.freeze(
  Object.fromEntries(pageManifest.pages.map((page) => [page.id, page.route])),
);

const navRoutes = Object.freeze({
  我的工作台: 'p01',
  领域研究: 'h01',
  '岐研 AI': 'ai01',
  科研资产: 'a01',
  管理与治理: 'g02',
});

function navigate(route) {
  if (window.location.pathname + window.location.search === route) return;
  window.location.assign(route);
}

export function goToPage(pageId, context = {}) {
  const current = readContext(window.location.search);
  // Detail return links and source-page filters are not list query parameters.
  const inherited = pageId === 'r01' || pageId === 't01'
    ? (current.hubId === 'lingshu-xinyu' ? {hubId: current.hubId} : {})
    : current;
  navigate(buildPageRoute(pageRoutes, pageId, {...inherited, ...context}));
}

export function goToWorkspace(pageId) {
  if (!Object.values(navRoutes).includes(pageId)) throw Error('未知平台入口');
  navigate(buildPageRoute(pageRoutes, pageId));
}

export function goToNav(label) {
  const pageId = Object.hasOwn(navRoutes, label) ? navRoutes[label] : null;
  if (pageId) goToWorkspace(pageId);
}
