const sourceFile = {
  title: 'CRF表 V1.0（2026-11-27）',
  sha256: '0854b70e17af3dcf700cf8e7facc4a07d3cd7dfb610e4b8711dbc3154588b39c'
};

function crf(key, name, keywords, section, instruction, fields) {
  return {
    key, name, category: '研究表单', keywords,
    source: {...sourceFile, section},
    schema: {
      schemaVersion: 'form-schema.v1',
      presentation: {title: name, instruction, attribution: sourceFile.title + ' · ' + section},
      fields: fields.map(field => field.type==='select' && /_state$|_status$/.test(field.key) ? {...field, visitCheck:key} : field)
    },
    scoring: null,
    allowedCaptureModes: ['researcher']
  };
}

const text = (key, label) => ({key, label, type: 'text', required: false, score: false});
const measure = (key, label, unit, type = 'number') => ({key, label, unit, type, required: false, score: false, min: 0});
const select = (key, label, values) => ({
  key, label, type: 'select', required: true, score: false,
  options: Object.entries(values).map(([value, label]) => ({value, label}))
});

// Both records have the same 21 observations in source order. Only the second
// records a comparison, made by the assessor rather than inferred from names.
const symptoms = [
  '心境低落', '兴趣减退', '多思善虑', '急躁易怒', '喜太息',
  '胸胁胀满或疼痛', '胸闷', '心悸', '咽中梗阻感',
  '夜寐不安', '多梦', '倦怠乏力', '头晕', '善忘', '腰背酸痛',
  '纳呆', '脘腹胀满', '口苦', '便溏', '便干', '小便短赤'
];

function syndrome(prefix) {
  return [
    ...symptoms.map((label, index) => select(prefix + 'sx' + (index + 1), label, {
      present: '有（＋）', absent: '无（－）', not_assessed: '未评（？）'
    })),
    text(prefix + 'other', '其他表现'),
    text(prefix + 'tongue', '舌色'),
    text(prefix + 'shape', '舌形、瘀点或瘀斑'),
    text(prefix + 'coat_color', '苔色'),
    text(prefix + 'coat', '苔质（薄厚、润燥、腻等）'),
    text(prefix + 'pulse_l', '左脉'),
    text(prefix + 'pulse_r', '右脉'),
    select(prefix + 'main_state', '主证判定', {assessed: '已判定', uncertain: '暂不能判定'}),
    text(prefix + 'main', '主证名称（已判定时填写）'),
    select(prefix + 'other_state', '兼证判定', {absent: '无', present: '有', uncertain: '暂不能判定'}),
    text(prefix + 'secondary', '兼证名称（有兼证时填写）'),
    text(prefix + 'basis', '辨证依据（症状及舌脉表现）')
  ];
}

function examination(prefix, timing, states) {
  return [
    select(prefix + 'status', timing + '检查情况', states),
    text(prefix + 'ear_l', timing + '左耳'),
    text(prefix + 'ear_r', timing + '右耳'),
    measure(prefix + 'sbp', timing + '收缩压', 'mmHg'),
    measure(prefix + 'dbp', timing + '舒张压', 'mmHg'),
    measure(prefix + 'pulse', timing + '脉搏', '次/分', 'integer'),
    text(prefix + 'reason', timing + '异常或缺失原因')
  ];
}

const examStates = {done: '已检查', partial: '部分检查', not_assessed: '未检查'};
const sampleStates = {collected: '已采集', not_collected: '未采集', unknown: '未记录'};
const syndromeKeywords = '中医 辨证 主证 兼证 症状 舌象 脉象 taVNS';
const syndromeInstruction = '由中医师逐项评定。未评请选择“未评”，再记录舌脉表现和辨证依据。';

export const visitCrfs = [
  crf('tcm-baseline-v1', '中医证候记录（基线）', syndromeKeywords + ' 第0周',
    '中医证候记录（基线）第13页', syndromeInstruction, syndrome('base_')),
  crf('tcm-recheck-v1', '中医证候记录（复评）', syndromeKeywords + ' 第8周 主证变化',
    '中医证候记录（第8周）第15页', syndromeInstruction + '请与基线主证对照。', [
      ...syndrome('rev_'),
      select('rev_change', '主证变化', {same: '相同', changed: '改变', incomparable: '无法比较'}),
      text('rev_baseline', '基线主证'),
      text('rev_note', '主证变化附注')
    ]),
  crf('ear-vitals-v1', '耳部与生命体征', '耳部 安全检查 血压 脉搏 筛选 基线 第8周 taVNS',
    '试验流程图、样本及安全检查记录 第3、14、16页',
    '筛选或复查时填写常规检查。基线首次刺激前后分别记录，其他访视的刺激后检查选“不适用”。', [
      ...examination('pre_', '常规或刺激前 · ', examStates),
      ...examination('post_', '首次刺激后 · ', {...examStates, not_applicable: '不适用'})
    ]),
  crf('sample-collection-v1', '样本采集记录', '血液 血清 血浆 粪便 样本留取 处理 入库 基线 第8周 taVNS',
    '样本及安全检查记录 第14、16页',
    '按样本编码填写实际采集时间和实采量。未采集时留空数量，记录原因。请勿填写个人身份信息。', [
      select('blood_status', '血液采集情况', sampleStates),
      text('blood_time', '采血日期和时间'),
      measure('blood_ml', '血液实采量', 'mL'),
      text('serum_code', '血清编号'),
      text('plasma_code', '血浆编号'),
      text('blood_storage', '血清与血浆分装及保存'),
      select('stool_status', '粪便留取情况', sampleStates),
      text('stool_time', '粪便留取日期和时间'),
      measure('stool_g', '粪便实采量', 'g'),
      text('stool_code', '粪便样本编号'),
      text('storage_time', '处理与入库日期和时间'),
      text('storage_site', '保存位置'),
      text('sample_reason', '异常或缺失原因')
    ])
];
