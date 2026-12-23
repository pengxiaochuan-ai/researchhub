// SHA-256 pins the seven-row appendix image (word/media/image2.png, rId7)
// in 量表合集.docx, independently of the other instruments.
// PHQ and GAD-7 Instructions pp. 3, 6, 8 (scoring and terms of use):
// https://www.hss.gov.nt.ca/professionals/en/instructions-patient-health-questionnaire-phq-and-gad-7-measures
const items = [
  '感觉紧张、焦虑或急切',
  '不能停止或者控制担忧',
  '对各种各样的事情担忧过多',
  '很难放松下来',
  '由于不安而无法静坐',
  '变得容易烦恼或急躁',
  '感到似乎有可怕的事情而害怕'
];
const labels = ['完全不会', '有几天', '一半以上时间', '几乎每天'];

export const visitGad7 = {
  key: 'gad7-zh-v1',
  indexId: 'T016',
  name: 'GAD-7 广泛性焦虑量表',
  category: '电子量表',
  keywords: 'GAD7 焦虑症状 自评 过去两周',
  source: {
    title: '《中国医学前沿杂志（电子版）》2020年第12卷第8期',
    section: '第69页附表2 广泛性焦虑量表（GAD-7）',
    sha256: '029346767895381ccb3fe9429f4e12747782dea686fb51b000e386296870bcc8',
    manualSha256: '6ed2f00f97e438c1168cd702d38d31fc923031445c720653005f138aa424228a'
  },
  schema: {
    schemaVersion: 'form-schema.v1',
    presentation: {
      title: '广泛性焦虑量表（GAD-7）',
      recallPeriodPrompt: '在过去2周内，您有多少时间受下列问题困扰？',
      instruction: '每题请选择一项。',
      attribution: '由 Robert L. Spitzer、Janet B.W. Williams、Kurt Kroenke 等人开发，获 Pfizer Inc. 教育基金支持。无需许可即可复制、翻译、展示或分发本量表。'
    },
    fields: items.map((text, i) => ({
      key: 'gad7_q' + (i + 1), label: (i + 1) + '. ' + text,
      type: 'integer', required: true, score: true, min: 0, max: 3,
      choices: labels.map((label, value) => ({value, label}))
    }))
  },
  scoring: {algorithm: 'numeric-sum-v1'},
  allowedCaptureModes: ['researcher', 'patient_h5']
};
