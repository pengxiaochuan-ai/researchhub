"""Isolated UI regression. No Hub server, network access, actual grants or paid requests."""
import json
import re
import subprocess
from datetime import datetime
from pathlib import Path
from urllib.parse import parse_qs, urlsplit

from playwright.sync_api import sync_playwright, expect


root = Path(__file__).resolve().parents[1]
out = root / '.tmp' / 'a18' / datetime.now().strftime('browser-%Y%m%d-%H%M%S')
out.mkdir(parents=True)
component = """
import React from 'react';
import {createRoot} from 'react-dom/client';
import './src/design-tokens.css';
import './pages/shared/missing-pages.css';
import './pages/ai01/src/style.css';
import './pages/shared/real-ai-workspace.css';
import ReportQaWorkspace from './pages/shared/ReportQaWorkspace.jsx';
import {readReportQaRoute} from './src/report-asset-qa.js';
const user={accountId:'owner',tenantId:'tenant',authVersion:1,
 studyGroups:[{id:'other',researchProjects:[{id:'other-project'}]},{id:'group',researchProjects:[{id:'project'}]}]};
createRoot(document.getElementById('root')).render(<ReportQaWorkspace user={user} route={readReportQaRoute(location.search)}/>);
"""
build = """
const esbuild=require('module').createRequire(require.resolve('vite'))('esbuild');
esbuild.buildSync({stdin:{contents:process.argv[1],resolveDir:process.cwd(),loader:'jsx'},jsx:'automatic',
 bundle:true,outfile:process.argv[2],define:{'import.meta.env':'{}'}});
"""
subprocess.run(['node', '-e', build, component, str(out / 'qa.js')], cwd=root, check=True)
status = dict(title='合成配对报告', version=2, reportKind='paired', canSearch=True, canGenerate=True,
              accessRevision='a' * 64, validForMs=60000)
part = dict(id='rf-0001-aaaaaaaaaaaa', quoteHash='a' * 64, startLine=10, endLine=14,
            headingPath=['观察值 · 配对变化（RECHECK 复查减基线）'],
            text='单位：分\n\n| 指标 | 结果 |\n| --- | --- |\n| 样本标准差 | 3 |')
question = '请解释配对变化的样本标准差'
calls, errors = [], []


lost = []
first_request = []


def serve(route):
    request = route.request
    u = urlsplit(request.url)
    if u.hostname != 'report.test':
        return route.abort()
    if u.path in ['/qa.js', '/qa.css']:
        return route.fulfill(path=out / u.path[1:])
    if u.path == '/pages/ai01/':
        return route.fulfill(content_type='text/html', body='<meta charset="utf-8"><link rel="stylesheet" href="/qa.css"><main id="root" class="real-ai-workspace"></main><script src="/qa.js"></script>')
    if not u.path.startswith('/api/'):
        return route.abort()
    assert request.headers['x-study-group-id'] == 'group'
    assert request.headers['x-research-project-id'] == 'project'
    calls.append(u.path.split('/')[-1])
    if request.method == 'POST' and u.path.endswith('/history/search'):
        assert request.post_data_json == {'page': 1, 'limit': 20}
        return route.fulfill(json={'items': [dict(title='本课题的会话', id='synthetic', kind='hub', studyGroupId='group', researchProjectId='project',
                                                 updatedAt='2026-12-22T12:00:00Z')], 'page': 1, 'hasMore': False})
    if request.method == 'GET' and u.path.endswith('/report-qa'):
        return route.fulfill(json=status)
    if request.method == 'POST' and u.path.endswith(('/generate', '/result')):
        assert request.post_data_json['question'] == question
        assert set(request.post_data_json) == {'question', 'requestKey'}
        if calls.count('generate') == 5:
            assert u.path.endswith('/generate')
            lost[:] = [request.post_data_json['requestKey']]
            return route.fulfill(json=dict(schema='rh-report-qa-generation.v1', status='ready', generated=False,
                                           providerStatus='provider_balance', paragraphs=[], evidence=[part]))
        if calls.count('generate') == 4:
            if u.path.endswith('/generate'):
                lost.append(request.post_data_json['requestKey'])
            else:
                assert request.post_data_json['requestKey'] == lost[0]
                if calls.count('result') == 4:
                    return route.fulfill(status=503, json=dict(code='ASSET_CATALOG_REPORT_RESULT_UNAVAILABLE', message='请核对上次生成用量。'))
            return route.abort()
        if calls.count('generate') == 1:
            if u.path.endswith('/generate'):
                first_request.append(request.post_data_json.copy())
                lost.append(request.post_data_json['requestKey'])
                return route.fulfill(json={'schema':'rh-report-qa-wait.v1','state':'pending'})
            assert request.post_data_json == first_request[0]
            if lost:
                assert request.post_data_json['requestKey'] == lost.pop()
        return route.fulfill(json=dict(schema='rh-report-qa-generation.v1', status='ready', generated=True,
                                       scope='配对变化按受试者逐人计算复查减基线，再汇总差值。',
                                       paragraphs=[dict(sourceId=part['id'], text='样本标准差描述差值的离散程度。')],
                                       evidence=[part]))
    if request.method == 'POST' and u.path.endswith('/charge'):
        assert request.post_data_json == {'requestKey': lost[0]}
        if calls.count('charge') in (1, 3):
            return route.fulfill(json=dict(state='reconciliation_required', reservedTokens='8480'))
        return route.fulfill(json=dict(state='settled', totalTokens=321))
    raise AssertionError(u.path)


with sync_playwright() as pw:
    browser = pw.chromium.launch(channel='chrome', headless=True)
    context = browser.new_context(viewport={'width': 1280, 'height': 900}, record_video_dir=out)
    context.route('**/*', serve)
    page = context.new_page()
    page.on('pageerror', lambda err: errors.append(str(err)))
    page.set_default_timeout(6000)
    try:
        page.goto('https://report.test/pages/ai01/?reportQa=1&assetId=asset&version=2&studyGroupId=group&researchProjectId=project')
        row = page.get_by_role('link', name=re.compile('本课题的会话'))
        expect(row).to_be_visible()
        assert parse_qs(urlsplit(row.get_attribute('href')).query) == {
            'sessionId': ['synthetic'], 'studyGroupId': ['group'], 'researchProjectId': ['project']}
        q = page.get_by_label('研究问题')
        expect(q).to_have_attribute('placeholder', re.compile('配对变化'))
        q.fill(question)
        button = page.get_by_role('button', name='生成解读', exact=True)
        result = page.get_by_label('AI 解读', exact=True)
        button.click()
        expect(result).to_contain_text('复查减基线')
        cite = result.get_by_role('link', name='来源1')
        assert 'startLine=10&endLine=14' in cite.get_attribute('href')
        assert cite.get_attribute('target') == '_blank'
        page.screenshot(path=out / 'paired.png', full_page=True)
        status.update(validForMs=60000)
        page.reload()
        recover = page.get_by_role('button', name='找回上次解读（不计费）')
        expect(recover).to_be_enabled()
        expect(q).to_have_value(question)
        expect(result).to_have_count(0)
        assert calls.count('generate') == 1 and calls.count('result') == 1
        assert '离散程度' not in page.evaluate('JSON.stringify(sessionStorage)')
        recover.click()
        expect(result).to_contain_text('复查减基线')
        assert calls.count('generate') == 1 and calls.count('result') == 2
        page.screenshot(path=out / 'recovered.png', full_page=True)
        status.update(validForMs=2000)
        page.get_by_role('button', name='重新核对', exact=True).click()
        page.get_by_role('button', name='重新生成（另计费）').click()
        expect(result).to_be_visible()
        status.update(canSearch=False, canGenerate=False, validForMs=0, accessRevision=None)
        expect(page.get_by_text(re.compile('已撤销或到期'))).to_be_visible()
        expect(result).to_have_count(0)
        expect(recover).to_have_count(0)
        assert 'requestKey' not in page.evaluate('JSON.stringify(sessionStorage)')
        page.screenshot(path=out / 'expired.png', full_page=True)
        # Simulate a different access revision arriving from another tab.
        status.update(canSearch=True, canGenerate=True, validForMs=60000, accessRevision='b' * 64)
        page.get_by_role('button', name='重新核对', exact=True).click()
        expect(button).to_be_enabled()
        button.click()
        expect(result).to_be_visible()
        status.update(accessRevision='c' * 64)
        page.evaluate("new BroadcastChannel('qiyan.report-access.v1').postMessage('recheck')")
        expect(result).to_have_count(0)
        expect(button).to_be_enabled()
        assert calls.count('generate') == 3
        button.click()
        receipt = page.get_by_role('button', name='核对上次用量')
        expect(receipt).to_be_visible()
        page.reload()
        expect(receipt).to_be_visible()
        expect(button).to_have_count(0)
        recover.click()
        expect(page.get_by_role('alert')).to_contain_text('未重新生成或扣费')
        expect(recover).to_have_count(0)
        expect(receipt).to_be_enabled()
        receipt.click()
        expect(page.get_by_text(re.compile('待对账，已预留 8480 Token，实际用量尚未确认'))).to_be_visible()
        expect(page.get_by_text(re.compile('已结算'))).to_have_count(0)
        assert calls.count('generate') == 4
        page.screenshot(path=out / 'charge-held.png', full_page=True)
        receipt.click()
        expect(page.get_by_text(re.compile('已结算 321 Token'))).to_be_visible()
        expect(page.get_by_role('button', name='重新生成（另计费）')).to_be_enabled()
        assert calls.count('generate') == 4 and calls.count('charge') == 2 and calls.count('result') == 4
        page.screenshot(path=out / 'charge-only.png', full_page=True)
        page.get_by_role('button', name='重新生成（另计费）').click()
        expect(page.get_by_role('alert')).to_contain_text('模型服务余额不足')
        expect(receipt).to_be_visible()
        expect(page.get_by_role('button', name='检索报告依据')).to_be_enabled()
        expect(q).to_have_value(question)
        expect(result).to_have_count(0)
        receipt.click()
        expect(page.get_by_text(re.compile('已预留 8480 Token'))).to_be_visible()
        page.reload()
        expect(recover).to_be_enabled()
        q.fill('请解释另一项指标')
        expect(recover).to_have_count(0)
        expect(receipt).to_be_visible()
        page.reload()
        expect(receipt).to_be_visible()
        expect(recover).to_have_count(0)
        assert calls.count('generate') == 5 and calls.count('charge') == 3 and calls.count('result') == 4
        page.screenshot(path=out / 'provider-balance.png', full_page=True)
        assert not errors, errors
        print(json.dumps(dict(browser=browser.version, calls=calls, output=str(out))))
    finally:
        context.close()
        browser.close()
