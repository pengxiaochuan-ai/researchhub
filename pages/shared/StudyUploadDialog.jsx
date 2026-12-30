import {studyDataReturnHref} from '../../src/study-data-navigation.js';
import {profileUploadHint} from '../../src/subject-profile-import-session.js';
import React from 'react';import ConfirmDialog from './ConfirmDialog.jsx';import {Button} from './Components.jsx';import './StudyUploadDialog.css';
export default function StudyUploadDialog({draft,onChange,onCancel,onUpload,onReload}){
 if(!draft)return null;
 return <ConfirmDialog title="上传研究数据" danger={false} confirmLabel="上传并检查" busy={draft.submitting} confirmDisabled={draft.loading||!draft.studyId||Boolean(draft.error)} onCancel={onCancel} onConfirm={onUpload} returnFocus={draft.returnFocus}>
  <div className="agent-study-upload"><ul aria-label="本次选择的文件">{draft.files.map((f,i)=><li key={i}>{f.name}</li>)}</ul>
   {draft.loading?<p role="status">正在读取可用研究…</p>:draft.captureTarget?(draft.studyId?<p>本次访视 · {draft.targets.find(t=>t.id===draft.studyId)?.name}</p>:!draft.error&&<p role="alert">文件尚未上传。本次访视暂不能导入表格，请核对录入权限、访视状态及固定表单。<a href={studyDataReturnHref(draft.captureTarget)}>返回本次访视核对采集要求</a></p>):<label>归属研究<select value={draft.studyId} disabled={draft.submitting||Boolean(draft.pinnedStudyId)} onChange={e=>onChange(e.target.value)}><option value="">请选择研究</option>{draft.targets.map(t=><option key={t.id} value={t.id}>{t.name}</option>)}</select></label>}
   {!draft.captureTarget&&!draft.loading&&!draft.targets.length&&!draft.error&&<p>当前没有可导入的研究，请联系研究负责人核对上传权限。</p>}
   {!draft.captureTarget&&!draft.loading&&draft.pinnedStudyId&&!draft.studyId&&<p role="alert">原上传对应的研究当前不可用，请先核对原上传结果。</p>}
   {draft.error&&<p role="alert">{draft.error} <Button disabled={draft.loading||draft.submitting} onClick={onReload}>重新读取研究</Button></p>}
   {draft.captureTarget?draft.studyId&&<p>仅上传当前受试者本次访视的一行数据，核对后再确认导入。</p>:<p>{profileUploadHint(draft.files)}上传后自动检查，确认导入后才会更新数据。</p>}
  </div>
 </ConfirmDialog>;
}
