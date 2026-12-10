// Build the Korean draft of the final report (CVPR-like two-column Word layout, matching the proposal).
const fs = require('fs');
const path = require('path');
const {
  Document, Packer, Paragraph, TextRun, ImageRun, Table, TableRow, TableCell,
  AlignmentType, SectionType, WidthType, BorderStyle, VerticalAlign, ShadingType,
} = require('docx');

const OUT_DIR = process.argv[2];
const FIG = path.join(OUT_DIR, 'figs');

const LATIN = 'Times New Roman', KOR = 'Batang';
const F = { ascii: LATIN, hAnsi: LATIN, eastAsia: KOR, cs: LATIN };
const PAGE = { size: { width: 12240, height: 15840 }, margin: { top: 1440, bottom: 1440, left: 1152, right: 1152 } };
const COL_SPACE = 432;                       // 0.3 in
const TEXT_W = 12240 - 1152 * 2;             // 9936 dxa = 6.9 in
const COL_W = (TEXT_W - COL_SPACE) / 2;      // 4752 dxa = 3.3 in
const BODY = 19;                              // 9.5 pt

// ---------- inline markup: **bold**, *italic*, _{sub}, ^{sup}, [[hl]]highlight[[/hl]] ----------
function runs(text, base = {}) {
  const out = [];
  const re = /(\*\*[^*]+\*\*|\*[^*]+\*|_\{[^}]+\}|\^\{[^}]+\}|\[\[hl\]\][\s\S]*?\[\[\/hl\]\])/g;
  let last = 0, m;
  const push = (t, extra = {}) => { if (t) out.push(new TextRun({ text: t, font: F, size: BODY, ...base, ...extra })); };
  while ((m = re.exec(text))) {
    push(text.slice(last, m.index));
    const tok = m[0];
    if (tok.startsWith('**')) push(tok.slice(2, -2), { bold: true });
    else if (tok.startsWith('[[hl]]')) push(tok.slice(6, -7), { highlight: 'yellow', bold: true });
    else if (tok.startsWith('*')) push(tok.slice(1, -1), { italics: true });
    else if (tok.startsWith('_{')) push(tok.slice(2, -1), { subScript: true });
    else if (tok.startsWith('^{')) push(tok.slice(2, -1), { superScript: true });
    last = m.index + tok.length;
  }
  push(text.slice(last));
  return out;
}
const P = (text, o = {}) => new Paragraph({
  children: runs(text, o.run || {}),
  alignment: o.align || AlignmentType.JUSTIFIED,
  indent: o.noIndent ? undefined : { firstLine: o.firstLine ?? 200, left: o.left },
  spacing: { before: o.before ?? 0, after: o.after ?? 40, line: 252 },
  keepNext: o.keepNext,
});
const H1 = (t) => new Paragraph({ children: [new TextRun({ text: t, font: F, size: 24, bold: true })], spacing: { before: 200, after: 80 }, keepNext: true });
const H2 = (t) => new Paragraph({ children: [new TextRun({ text: t, font: F, size: 21, bold: true })], spacing: { before: 120, after: 50 }, keepNext: true });
const H3 = (t) => new Paragraph({ children: [new TextRun({ text: t, font: F, size: 20, bold: true })], spacing: { before: 100, after: 40 }, keepNext: true });
// paragraph that starts with a bold run-in heading, like the proposal ("단어 과제. ...")
const RP = (head, text, o = {}) => new Paragraph({
  children: [new TextRun({ text: head + ' ', font: F, size: BODY, bold: true }), ...runs(text)],
  alignment: AlignmentType.JUSTIFIED, indent: { firstLine: 200 }, spacing: { after: 40, line: 252 },
});
const BUL = (text) => new Paragraph({ children: runs(text), alignment: AlignmentType.JUSTIFIED, indent: { left: 300, hanging: 160 }, spacing: { after: 30, line: 252 }, bullet: { level: 0 } });
const EQ = (text, num) => new Paragraph({
  children: [...runs(text, { italics: false }), new TextRun({ text: `\t(${num})`, font: F, size: BODY })],
  tabStops: [{ type: 'right', position: COL_W - 60 }], alignment: AlignmentType.CENTER, spacing: { before: 60, after: 60 },
});
const CAP = (label, text) => new Paragraph({
  children: [new TextRun({ text: label + ' ', font: F, size: 16, bold: true }), ...runs(text, { size: 16 })],
  alignment: AlignmentType.JUSTIFIED, spacing: { before: 40, after: 140, line: 228 },
});
const SUB = (text) => new Paragraph({ children: runs(text, { size: 16 }), alignment: AlignmentType.LEFT, spacing: { before: 60, after: 30 }, keepNext: true });
const TODO = (text) => new Paragraph({
  children: runs(`[[hl]]${text}[[/hl]]`),
  alignment: AlignmentType.LEFT, spacing: { before: 40, after: 80, line: 252 },
  border: { top: { style: BorderStyle.SINGLE, size: 6, color: 'C00000' }, bottom: { style: BorderStyle.SINGLE, size: 6, color: 'C00000' }, left: { style: BorderStyle.SINGLE, size: 6, color: 'C00000' }, right: { style: BorderStyle.SINGLE, size: 6, color: 'C00000' } },
});

// ---------- images ----------
function pngSize(file) { const b = fs.readFileSync(file); return [b.readUInt32BE(16), b.readUInt32BE(20)]; }
function IMG(name, widthIn) {
  const file = path.join(FIG, name); const [w, h] = pngSize(file);
  const wpx = Math.round(widthIn * 96), hpx = Math.round(wpx * h / w);
  return new Paragraph({ children: [new ImageRun({ type: 'png', data: fs.readFileSync(file), transformation: { width: wpx, height: hpx } })], alignment: AlignmentType.CENTER, spacing: { before: 80, after: 20 }, keepNext: true });
}

// ---------- booktabs-style tables ----------
const NONE = { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' };
const RULE = (sz) => ({ style: BorderStyle.SINGLE, size: sz, color: '000000' });
function TBL(rows, widthsRel, o = {}) {
  const total = o.width ?? (o.full ? TEXT_W - 200 : COL_W);
  const sum = widthsRel.reduce((a, b) => a + b, 0);
  const widths = widthsRel.map((r) => Math.floor(total * r / sum));
  widths[widths.length - 1] += total - widths.reduce((a, b) => a + b, 0);
  const nHead = o.head ?? 1;
  const midRules = new Set(o.midRules || []);
  const trs = rows.map((cells, ri) => new TableRow({
    cantSplit: true,
    children: cells.map((c, ci) => new TableCell({
      width: { size: widths[ci], type: WidthType.DXA },
      verticalAlign: VerticalAlign.CENTER,
      margins: { top: 20, bottom: 20, left: 50, right: 50 },
      shading: o.shadeRows && o.shadeRows.includes(ri) ? { type: ShadingType.CLEAR, color: 'auto', fill: 'FFF2CC' } : undefined,
      borders: {
        top: ri === 0 ? RULE(10) : (midRules.has(ri) ? RULE(4) : NONE),
        bottom: ri === rows.length - 1 ? RULE(10) : (ri === nHead - 1 ? RULE(5) : NONE),
        left: NONE, right: NONE,
      },
      children: [new Paragraph({ children: runs(String(c), { size: o.size || 15, bold: ri < nHead }), alignment: ci === 0 || (o.leftCols || []).includes(ci) ? AlignmentType.LEFT : AlignmentType.CENTER, spacing: { after: 0, line: 220 }, keepNext: true, keepLines: true })],
    })),
  }));
  return new Table({ rows: trs, width: { size: total, type: WidthType.DXA }, columnWidths: widths, alignment: o.alignLeft ? AlignmentType.LEFT : AlignmentType.CENTER, borders: { top: NONE, bottom: NONE, left: NONE, right: NONE, insideHorizontal: NONE, insideVertical: NONE } });
}

// ======================================================================
// CONTENT
// ======================================================================
const title = [
  new Paragraph({ children: [new TextRun({ text: '다국어 LLM의 영어 경유 현상으로 살펴본 Logit Lens의 충실성:', font: F, size: 30, bold: true })], alignment: AlignmentType.CENTER, spacing: { after: 0 } }),
  new Paragraph({ children: [new TextRun({ text: 'Logit Lens는 영어 경유를 과장하는가?', font: F, size: 30, bold: true })], alignment: AlignmentType.CENTER, spacing: { after: 160 } }),
  new Paragraph({ children: [new TextRun({ text: '민지원\u2003양동균\u2003이가윤\u2003표지훈', font: F, size: 22 })], alignment: AlignmentType.CENTER, spacing: { after: 40 } }),
  new Paragraph({ children: [new TextRun({ text: '경희대학교 설명및신뢰가능한AI · 8팀', font: F, size: 22 })], alignment: AlignmentType.CENTER, spacing: { after: 80 } }),
  new Paragraph({ children: [new TextRun({ text: '[v2, 2026-12-10. 한국어 최종본. 최종 제출본은 영어로 번역 예정.]', font: F, size: 16, italics: true, color: '7F7F7F' })], alignment: AlignmentType.CENTER, spacing: { after: 200 } }),
];

const s1 = [
  new Paragraph({ children: [new TextRun({ text: 'Abstract', font: F, size: 24, bold: true })], alignment: AlignmentType.CENTER, spacing: { after: 80 } }),
  P('다국어 LLM이 중간 층에서 영어를 거쳐 "생각한다"는 해석은 주로 logit lens 판독에 근거한다. 그러나 logit lens는 최종 층용 언임베딩 행렬 *W*_{U}를 기저가 다른 중간 층에 그대로 적용하므로, 관찰된 영어 가운데 얼마가 모델의 실제 연산이고 얼마가 판독 도구의 산물인지 분명하지 않다. 본 연구는 한국어→중국어 단어 번역에서 logit lens의 영어 판독이 과장되는지와 그 원인을 검증하였다. 원인 후보로 입력과 무관한 평균 성분(가설 1)과 중간 층과 최종 층의 기저 차이(가설 2)를 세우고, logit lens를 평균 제거 lens 및 tuned lens와 비교하였다. Llama-3.2-3B에서 logit lens의 중간 층 라틴 문자 비중은 0.94였으나, 평균 성분을 제거해도 줄지 않았고(0.95) tuned lens에서는 0.38로 감소하였다. 줄어든 것은 대부분 의미 없는 라틴 조각이었으며, 입력 개념에 특이적인 영어 단어 신호는 tuned lens에서도 번역 과제 기준 77–88% 유지되었다(EXAONE에서는 이 신호 자체가 거의 0이었다). lens를 쓰지 않는 행동 지표인 영어 다의어 간섭은 빈도를 맞춘 무관 단어 대비 평균 1.30 nat(약 3.7배)였고, 중간 층의 영어 방향을 제거하는 예비 개입에서는 방해어와 정답 확률이 함께 감소하였고, 방해어에 특이적인 감소는 사후 직교화 분석에서만 나타났다. 반면 lens 영어 점수가 문항별 간섭을 예측하는지(예측 1)는 표본 한계로 판정할 수 없었다. 결론적으로 가설 1은 기각되고 가설 2는 제한적으로 지지된다. logit lens는 영어 글자 비중과 "영어가 먼저 나온다"는 층별 영어 우위의 크기를 과장하지만, 개념 수준의 영어 신호까지 판독 산물로 볼 수는 없다.', { firstLine: 200 }),

  H1('1. 서론'),
  P('Wendler 등 [1]은 Français: "fleur" – 中文: " 프롬프트에서 Llama-2가 정답 "花"를 출력하지만, 중간 층을 logit lens [2]로 디코딩하면 영어 "flower"가 top-1 토큰으로 나타남을 보였다. 이를 근거로 다국어 LLM이 영어에 가까운 중간 개념 공간을 거쳐 처리한다는 해석이 널리 받아들여졌다. 그러나 logit lens는 중간 층이 최종 층과 같은 기저로 표현되어 있다는 가정을 전제하며, 이 가정은 학습 목표로 보장되지 않는다. 실제로 logit lens는 특정 어휘에 편향되어 있고 [3], 중간 층에서 tuned lens나 표현 기반 판독보다 영어를 더 많이 보여준다 [6]. 다만 판독 방법 간 불일치만으로는 어느 쪽이 모델의 실제 연산을 반영하는지 알 수 없다.'),
  P('본 연구의 질문은 다음과 같다. **RQ. Logit lens로 관찰한 영어는 모델이 영어로 처리한 흔적인가, lens가 만든 왜곡인가?** 이를 (1) logit lens의 결과를 얼마나 신뢰할 수 있는가, (2) logit lens는 영어 경유를 얼마나 과장하는가의 두 질문으로 나누어 다룬다. 검증 대상은 모델이 아니라 판독 도구인 logit lens이다.'),
  P('본 연구의 기여는 세 가지이다.'),
  BUL('**기저 차이와 관련된 영어 글자 비중.** 평균 제거 lens와 tuned lens를 logit lens와 비교하여, logit lens의 높은 영어 글자 비중이 입력 무관 평균 성분이 아니라 중간 층과 최종 층의 기저 차이와 관련됨을 보였다.'),
  BUL('**개념 특이적 영어 단어 신호.** 같은 영어 토큰을 관련 입력과 무관 입력에서 비교하는 지표(spec)로, 보정 후에도 개념 특이적 영어 단어 신호가 남음을 보였다. 다만 이 신호가 영어 고유의 것인지 언어 독립적 개념의 사영인지는 구분하지 못했다(5.2절).'),
  BUL('**lens 독립적 행동 근거.** lens에 의존하지 않는 영어 다의어 간섭 지표를 무관 단어·양성·의미 지정 대조로 검증하고, 예비 인과 개입으로 중간 층 영어 표상이 출력에 흔적을 남길 가능성을 시사하는 결과를 얻었다.'),

  H1('2. 관련 연구'),
  RP('다국어 LLM의 잠재 언어.', 'Wendler 등 [1]은 번역, 반복, 빈칸 채우기 과제에서 Llama-2의 층별 출력을 logit lens로 추적하였다. 초기 층에서는 의미 있는 토큰이 없고, 중간 층에서는 영어 토큰이 우세하며, 최종 층에서 목표 언어로 이동하는 패턴이 일관되게 나타났다. Zhong 등 [5]은 일본어 비중이 큰 모델에서 영어와 일본어가 모두 잠재 언어로 나타남을 보고하여, 잠재 언어가 학습 데이터 분포에 좌우됨을 시사하였다.'),
  RP('Logit lens.', 'logit lens [2]는 층 ℓ의 hidden state *h*_{ℓ}을 남은 층을 건너뛰고 최종 정규화와 *W*_{U}로 바로 디코딩한다.'),
  EQ('*p*_{ℓ} = softmax(*W*_{U} LN_{f}(*h*_{ℓ}))', 1),
  P('학습이 필요 없어 해석 연구의 표준 도구가 되었지만, 중간 층이 최종 층과 같은 기저로 표현되어 있다는 가정을 전제한다.'),
  RP('Logit lens의 충실성.', 'Belrose 등 [3]은 logit lens 출력이 특정 어휘에 편향되고 층마다 기저가 달라짐(representational drift)을 보이고, 층별 affine 변환을 학습하는 tuned lens를 제안하였다. Dumas 등 [4]은 activation patching으로 개념 표현이 언어와 독립적임을 보여, logit lens의 "영어"가 언어 독립적 개념이 *W*_{U}로 사영된 모습일 수 있음을 시사하였다. Bayazit 등 [6]은 상대 깊이 50–75% 구간에서 logit lens가 tuned lens나 GMM 기반 판독보다 영어에 더 많은 확률을 할당함을 보였으나, 어느 판독이 옳은지는 판정하지 않았다.'),
  RP('영어 방향의 인과적 역할.', '한편 영어 방향에 대한 개입이 다른 언어의 출력에도 영향을 준다는 근거가 보고되었다 [7, 8]. 따라서 본 연구는 모델이 영어를 전혀 쓰지 않는다고 주장하지 않으며, logit lens가 그 정도를 얼마나 과장하는지를 묻는다.'),

  RP('본 연구의 차별점.', 'Wendler 등 [1]은 logit lens 판독만으로 영어 경유를 주장하였고, Bayazit 등 [6]은 판독 도구끼리 결과가 다름을 보였을 뿐 어느 쪽이 옳은지는 판정하지 않았다. 본 연구는 (1) 불일치의 원인 후보(평균 성분, 기저 차이)를 가설로 세워 lens 비교로 검증하고, (2) lens에 의존하지 않는 행동 지표(영어 다의어 간섭)와 인과 개입으로 어느 판독이 모델 행동과 맞는지 따로 확인하며, (3) 영어 글자 비중과 개념 특이적 신호를 분리하여 "무엇이 과장이고 무엇이 남는가"를 묻는다는 점에서 구별된다.'),

  H1('3. 연구 질문 및 방법론'),
  H2('3.1 연구 질문과 가설'),
  RP('연구 질문.', 'logit lens로 관찰한 중간 층의 영어는 모델이 영어로 처리한 흔적인가, lens가 만든 왜곡인가? 이 질문을 다음의 중심 가설과 두 원인 가설로 구체화한다.'),
  RP('중심 가설.', 'logit lens는 중간 층에서 입력 내용과 무관하게 영어 토큰을 높게 읽으며, 그 결과 모델이 실제로 영어에 의존하는 정도보다 영어 경유를 과장하여 보여준다. 과장의 원인으로 다음 두 가설을 세운다.'),
  RP('가설 1 (평균 성분).', '입력과 무관하게 늘 영어 쪽으로 기우는 공통 성분이 있고, lens가 이를 영어로 읽는다. 맞다면 층별 평균 벡터를 뺀 뒤 읽을 때 영어가 줄어야 한다.'),
  RP('가설 2 (기저 차이).', '중간 층과 최종 층의 좌표계가 달라서 최종 층의 *W*_{U}로 중간 층을 읽으면 왜곡된 출력이 나온다. 맞다면 기저를 맞춘 lens(tuned lens)로 읽을 때 영어가 줄어야 한다. 단, 줄어든 것이 무관한 영어인지 개념에 맞는 영어까지인지는 별도 지표(spec)로 구분한다.'),
  H2('3.2 비교 lens'),
  P('두 가설을 검증하기 위해 네 가지 lens를 비교한다. 모두 판독 단계에만 적용하며 모델 계산은 바꾸지 않는다.'),
  BUL('**Logit lens**: 식 (1) 그대로.'),
  BUL('**평균 제거 lens**: *h*_{ℓ} − μ_{ℓ}을 logit lens로 읽는다. μ는 위키 문장 평균(μ_{wiki})과 같은 템플릿의 다른 문항 평균(μ_{task}) 두 가지이다 (가설 1).'),
  BUL('**Ridge affine**: *A*·*h*_{ℓ} + *b*를 최종 층 hidden state에 MSE로 맞춘 뒤 읽는다. 판독이 붕괴하여 증거로 쓰지 않았다(4.2.1절).'),
  BUL('**Tuned lens** [3]: 층마다 (*I* + Δ_{ℓ})*h*_{ℓ} + *b*_{ℓ}로 옮긴 뒤 *W*_{U}로 읽는다. 최종 출력 분포와의 KL로 학습하며 항등(= logit lens)에서 시작한다. 위키 ko·zh·en으로 최대 30 epoch 학습하였다 (가설 2).'),
  H2('3.3 행동 기준과 예측'),
  P('lens끼리의 비교만으로는 어느 판독이 옳은지 알 수 없으므로 [6], lens를 쓰지 않는 행동 기준으로 영어 다의어 간섭을 사용한다. 예를 들어 한국어 "봄"은 뜻이 하나지만 영어 번역어 spring은 "용수철"의 뜻도 가진다. 중국어에서 두 뜻은 春天과 弹簧으로 구분되므로, "봄"을 번역할 때 弹簧의 확률이 대조어("여름", "가을")를 입력했을 때보다 높다면 영어에만 있는 연결이 출력에 영향을 준 흔적이 된다.'),
  RP('예측 1 (행동 기준과의 일치).', 'lens의 영어 점수가 실제 처리를 반영한다면 문항 간에 간섭과 양의 상관을 보이고, 보정 lens에서도 유지되어야 한다.'),
  RP('예측 2 (인과 개입).', '중간 층에서 영어 방향을 제거하면 방해어 확률이 무관한 방향을 제거할 때보다 더 떨어져야 한다.'),
  H2('3.4 지표'),
  P('중간 층 구간 ℳ은 상대 깊이 25–75%이다(모델별 층은 Table 1). 수치는 따로 적지 않으면 ℳ 평균, 프롬프트 마지막 토큰, 템플릿 4개 평균이며, 신뢰구간은 문항 단위 bootstrap 95% CI, 단위는 nat(1 nat ≈ 확률 2.7배)이다.'),
  RP('충실도.', 'KL(최종 출력 ‖ lens 판독). 낮을수록 lens가 실제 출력을 잘 읽는다.'),
  RP('영어 글자 비중 E.', '*E* = *p*(라틴) / (*p*(라틴) + *p*(한자) + *p*(한글)). 분모(언어 질량)가 작으면 E를 신뢰하지 않는다.'),
  RP('개념 특이적 영어 신호 spec.', '같은 영어 단어 토큰을 관련 입력과 무관 입력에서 비교한다. 같은 토큰끼리 빼므로 토큰의 기본 빈도가 상쇄된다. A의 무관 입력은 대조어, C는 다른 문항의 입력이다.'),
  EQ('spec = log *p*(*e* | 관련 입력) − log *p*(*e* | 무관 입력)', 2),
  RP('간섭 I.', '방해어 *d*(예: 弹簧)에 대해 입력어 프롬프트 *x*_{w}(봄)와 대조어 프롬프트 *x*_{c}(여름, 가을)의 최종 출력 확률 차이이다. lens를 쓰지 않는다.'),
  EQ('*I* = log *p*(*d* | *x*_{w}) − mean_{c} log *p*(*d* | *x*_{c})', 3),
  P('입력어를 넣으면 중국어 단어가 전반적으로 오르는 일반 효과를 빼기 위해, 빈도·토큰 수를 맞춘 무관 중국어 단어로 같은 I를 계산해 뺀 *I*_{adj} = *I*(방해어) − mean *I*(무관 단어)를 함께 보고한다.'),
  RP('예측 1 지표.', 'lens 영어 점수 *s*_{L}은 ℳ에서 영어 다의어(spring)의 최대 log-prob이고, *r*_{L}은 *s*_{L}과 I의 부분 Spearman 상관(영어·한국어·방해어 빈도 통제)이다.'),
  RP('신뢰도.', 'I와 lens 점수의 템플릿 간 split-half 신뢰도는 0.78–0.99로, 사전에 정한 기준 0.7을 넘었다.'),
  H2('3.5 인과 개입 절차'),
  P('예측 2를 검증하기 위해 Llama의 중간 층(7–21층) 모든 위치에서 영어 다의어 방향 *g* ⊙ (*W*_{U}[" spring"] − mean *W*_{U})를 제거하고 최종 출력 log p의 변화를 측정한다. *g*는 최종 RMSNorm 가중치로, 이 방향은 logit lens가 spring 점수를 읽는 방향이다. " spring"은 각 문항 영어 다의어의 첫 토큰이다. 대조로는 문항마다 빈도를 맞춘 무관 영어 단어 8개의 방향을 같은 크기(‖Δ*h*‖)만큼 제거하며, 효과는 두 변화의 차이이다. 주 설정과 판정 기준은 결과를 보기 전에 정하였다.'),
];

const s2 = [
  H1('4. 실험'),
  H2('4.1 실험 설정'),
  H3('4.1.1 과제와 데이터셋'),
  P('주 과제는 한국어→중국어 단어 번역이다. 중국어는 영어와 문자 체계가 달라 판독의 언어 비중을 토큰 사전이 아닌 문자 종류(라틴·한자·한글)로 집계할 수 있고, 사전 점검에서 제안서에서 계획한 한국어→프랑스어보다 번역 정확도도 높았다. 프롬프트와 few-shot 예시는 한국어와 중국어로만 작성해 입력에서 영어를 배제하였고, 템플릿 4개의 평균을 사용한다. 문항별 영어 단어 신호(spec·gap)·상관·개입 분석은 4개 템플릿 중 3개 이상에서 정답을 생성한 문항(이하 "정답 3/4")을 주 분석으로 하고, 2개 이상인 문항("정답 2/4")을 보조로 본다. 단, 데이터셋 C의 spec은 전체 194문항을 기본으로 하고 정답 3/4(Llama 113, EXAONE 98문항)를 함께 보고하며, *B*_{zh}는 전체 194문항으로 계산한다. 템플릿별 정답 여부는 greedy로 생성한 최대 8토큰의 첫 단어가 정답 중국어와 앞부분이 일치하는지로 판정한다(번체는 간체로 바꾸고, 春天 대신 春처럼 정답의 앞부분만 낸 경우도 정답으로 본다). 번역을 해내지 못한 문항에서는 "번역하는 동안 중간 층에 무엇이 있는가"를 읽는 의미가 약하고, 영어 경유와 무관한 오답(환각) 요인이 섞인다. 이를 통제하기 위해 실제로 번역에 성공한 문항을 주 분석 대상으로 삼되, 템플릿 하나의 결과에 좌우되지 않도록 4개 중 3개를 기준으로 하였다. 정답 2/4는 문항 수를 늘려도 결과가 유지되는지 보는 민감도 확인이다. 충실도(KL)·영어 글자 비중(E)·층별 판독 곡선은 전체 문항(A 97, B 60행, C 194)으로 계산하고, 행동 간섭 I는 전체와 정답 3/4를 함께 보고한다. 문항 구성은 각 표와 그림에 표시한다. 데이터셋은 세 묶음이다(Table 1).'),
  RP('데이터셋 A (주 실험).', '한국어 단어는 뜻이 하나지만 그 영어 번역어가 다의어인 97문항으로 구성된다. 각 문항은 한국어 단어, 그에 대응하는 중국어 정답, 그리고 영어 번역어의 다른 뜻에 해당하는 중국어 방해어로 이루어진다. 예를 들어 "봄"의 정답은 春天이고, 영어 번역어 spring의 다른 뜻(용수철)에 해당하는 弹簧이 방해어가 된다. 한국어와 중국어 안에서는 봄과 弹簧이 연결되지 않으므로, 방해어 쪽 간섭은 영어 번역어를 거치는 연결이 있을 때 생기기 쉽다.'),
  RP('데이터셋 B (음성 대조).', '한국어 단어 자체가 동음이의어이고, 두 뜻의 영어 번역어가 서로 무관한 30단어로 구성된다. 각 단어에서 두 뜻을 번갈아 정답으로 삼아 총 60행(30단어 × 2방향)을 만들었다. 예를 들어 "배"는 船(ship)과 梨(pear)를 서로의 정답과 방해어로 갖는다. 이 경우 간섭은 영어가 아니라 한국어 원어의 중의성에서 비롯되므로, 영어 경유로 설명되지 않는 간섭의 기준선 역할을 한다.'),
  RP('데이터셋 C (일반 단어 통제).', '다의성이 없는 일반 단어 204문항으로 구성되며, few-shot 예시와 겹치는 10문항을 제외한 194문항을 분석에 사용하였다. 각 문항에는 의미적으로 무관한 단어 하나를 짝지었다(예: 바다 → 海, 무관 단어 culture/文化). 다의성이 없는 조건에서 영어 표상이 나타나는 정도를 재는 기준선으로 쓰인다.'),
  RP('보조 데이터.', '평균 성분 계산과 lens 학습에는 한국어·중국어·영어 위키백과 문장을 사용하였다(수집 스크립트 fetch_wiki.py, --n 1000). 데이터셋 A의 필터링 절차는 코드 저장소의 FILTERING.md에 기록하였고, B의 한국어 뜻 빈도는 국립국어원 자료를 참고하였다.'),
  H3('4.1.2 모델'),
  P('주 분석은 Llama-3.2-3B(base) [9]와 EXAONE-3.5-2.4B-Instruct [10]에서 수행하였다. 중간 층 구간 ℳ은 Llama 7–21층, EXAONE 8–22층이다. 세 번째 모델로 Qwen3-1.7B [11]를 별도 파이프라인에서 분석하였다(4.2.8절). 이 파이프라인은 tuned lens를 포함하지 않으므로 Qwen 결과는 가설 1, 예측 1, 간섭 지표의 양성 대조에만 쓰인다.'),
];

const tbl1 = [
  TBL([
    ['모델', '층', 'ℳ', '입력 형식', 'A 정답률', '정답 3/4 (A / B)'],
    ['Llama-3.2-3B', '28', '7–21', 'few-shot', '50.5%', '43 / 22'],
    ['EXAONE-3.5-2.4B', '30', '8–22', 'chat', '38.4%', '31 / 20'],
    ['Qwen3-1.7B†', '28', '7–21', 'few-shot', '56%‡', '–'],
  ], [2.6, 0.7, 1.0, 1.3, 1.2, 1.7], { size: 15 }),
  CAP('Table 1.', '실험 모델. A 정답률은 문항×템플릿 단위. †별도 파이프라인, tuned lens 없음. ‡별도 파이프라인의 정답 일치율(greedy 출력 첫 줄이 정답과 정확히 일치, A 99문항×템플릿 4). 주 파이프라인은 정답의 앞부분 일치를 허용하므로(4.1.1절) 판정 기준이 다르다. 데이터셋: A 97문항, B 60행, C 204문항(분석 194).'),
];

const s3 = [
  H3('4.1.3 실험 환경'),
  P('주 파이프라인(Llama·EXAONE)은 GPU 클러스터(MOANA, Slurm)에서 작업당 NVIDIA RTX A2000(5.8GB) 1장으로 실행하였다. 모델 전체가 GPU 메모리에 들어가지 않아 일부 층은 CPU로 내려 계산하였다. 소프트웨어는 Python 3.11, PyTorch 2.5.1(CUDA 12.1), Hugging Face Transformers 4.46.3이며, EXAONE은 이 Transformers 버전과 호환되는 2024-12-11 시점의 모델 저장소 코드를 고정해 불러왔다. 추론은 bf16으로 하였고 lens 학습·판독용 hidden state는 fp16으로 저장하였다. 별도 파이프라인(4.2.8절)은 Qwen·EXAONE을 같은 클러스터의 다른 노드에서, Llama를 Apple MPS(16GB) 환경에서 bf16으로 실행하였으며, EXAONE 실행에는 Transformers 5.1.0을 사용하였다.'),
  RP('재현 설정.', 'tuned lens는 층별 affine 변환(*D*, *b*)을 Adam(학습률 1e-4, 배치 128)으로 최대 30 epoch 학습하며 검증 손실이 3 epoch 개선되지 않으면 멈춘다(patience 3). 무작위 시드는 0으로 고정하였다. 신뢰구간은 문항 단위 bootstrap(2,000회 이상)으로 구하였다. 프롬프트 템플릿 4개, 데이터셋 A·B·C, 분석 코드는 팀 실험 저장소(https://github.com/ji2won/logit_lens, 브랜치 exp_jw)에 있다.'),
];

const s4 = [
  H2('4.2 결과 및 분석'),
  H3('4.2.1 Lens 충실도: tuned lens가 가장 충실하다'),
  P('Table 2(데이터셋 A, 번역·반복)와 Fig. 1(데이터셋 C, 번역)에서 tuned lens는 두 모델 모두 KL이 가장 낮았다. 평균 제거는 KL을 의미 있게 줄이지 못했다(Table 2에서 −0.5 ~ +0.3 nat, Fig. 1의 Llama에서 +0.44 nat). Ridge affine은 Llama에서 KL이 다소 낮았지만 EXAONE에서는 logit lens보다 나빴고, 판독이 입력과 무관하게 공백·줄바꿈으로 붕괴하였다. EXAONE 15층에서 affine 판독의 "기타"(공백·기호) 질량은 0.996, 판독 1위 최빈 토큰은 \'\\n\'(5,696회)이었다. 따라서 이후 "보정 lens"는 tuned lens를 뜻하며, affine 결과는 증거로 쓰지 않는다.'),
  P('Table 2와 Fig. 1과 별도로, tuned lens 학습이 정상적으로 이루어졌는지도 확인하였다. 학습에서 떼어 둔 위키 검증 문장(20%)에서 KL은 Llama 7층에서 logit lens 8.99, tuned lens 2.46, EXAONE 15층에서 logit lens 8.24, tuned lens 2.02였다. 이 값이 과제 프롬프트(Table 2, Fig. 1)보다 낮은 것은 검증 문장이 lens 학습 데이터와 같은 분포이기 때문으로 보인다. 또한 과제 프롬프트에서 tuned lens의 언어 질량(라틴 + 한자 + 한글)은 0.90 이상으로, affine과 달리 판독이 붕괴하지 않았다.'),
  TBL([
    ['모델 · 과제', 'logit', '평균 제거', 'affine', 'tuned'],
    ['Llama 번역', '9.36', '9.64', '9.07', '**7.09**'],
    ['Llama 반복', '10.56', '10.66', '8.14', '**5.87**'],
    ['EXAONE 번역', '10.93', '11.19', '15.59', '**8.83**'],
    ['EXAONE 반복', '12.84', '12.33', '16.92', '**11.41**'],
  ], [2.2, 1, 1.2, 1, 1]),
  CAP('Table 2.', 'KL(최종 출력 ‖ lens), 데이터셋 A 전체 97문항, ℳ 평균. 평균 제거는 μ_{wiki}. 낮을수록 충실하다.'),
];

const figKL = [IMG('paper_kl_layers_stacked.png', 3.25), CAP('Figure 1.', '층별 KL(최종 출력 ‖ lens). (a) Llama-3.2-3B, (b) EXAONE-3.5-2.4B ((a)와 세로축 눈금이 같다). 데이터셋 C 194문항, 번역 과제. 회색 띠는 중간 층 구간 ℳ. tuned lens(주황)는 중간 층 전체에서 logit lens보다 KL이 낮고 ℳ 평균도 가장 낮다(Llama: logit 9.08, 평균 제거 9.52, affine 8.19, tuned 6.47). 평균 제거(초록)는 logit lens(파랑)와 거의 겹친다. 점선은 ridge affine으로, Llama 13층 이후에는 tuned lens보다도 KL이 낮지만 판독이 공백·줄바꿈으로 붕괴한다(4.2.1절).')];

const s5 = [
  H3('4.2.2 영어 글자 비중 E: 가설 1 기각, 가설 2와 일치'),
  P('Table 3에서 평균 성분을 빼도 E는 그대로이거나 오히려 올랐다(Llama A 0.94 → 0.95). 평균 성분의 기여 몫은 −0.01–0.00이었고 판독 1위 토큰도 바뀌지 않았다. 반면 tuned lens에서 E는 Llama 0.94 → 0.38로 크게 줄었다(Table 3a). 이 감소는 lens 학습 데이터에 영어가 들어 있어서 생긴 것이 아니다. tuned lens를 영어를 뺀 한·중 위키로 학습해도 E는 Llama 0.380 → 0.380, EXAONE 0.553 → 0.536으로 거의 같았다(Table 3b). 반면 ridge affine은 학습 언어만 바꿔도 Llama의 E가 0.43에서 0.21로 크게 달라져, 4.2.1절의 판독 붕괴와 함께 affine을 증거에서 제외한 또 하나의 근거가 된다(Table 3b). 영어 번역이 필요 없는 반복 과제(0.93 → 0.41)와 데이터셋 A·B·C 모두에서 거의 같은 값이 나타나므로, logit lens의 높은 E는 번역 때문이라기보다 중간 층을 logit lens로 읽을 때 과제와 무관하게 생기는 현상으로 보인다.'),
  P('같은 은닉 상태를 두 lens로 읽으면 차이가 분명하다. Llama 14층에서 logit lens의 라틴 질량은 0.785이고 판독 1위는 \'afi\', \'anzi\', \'onium\' 같은 의미 없는 조각이었다. 같은 상태를 tuned lens로 읽으면 한자 질량이 0.843이고 1위는 \'人\', \'散\', \'排\'였다. 또한 프롬프트에 영어 단어를 직접 넣으면 tuned lens의 라틴 질량은 0.349 → 0.511(상대적으로 46% 증가)로 반응했지만 logit lens는 0.826 → 0.831(상대적으로 0.6% 증가)로 거의 반응하지 않았다(Fig. 2c). logit lens의 라틴 질량은 입력 내용과 무관한 판독 바닥값에 가깝다.'),
  P('다만 E는 모든 라틴 토큰의 비중이고, Wendler 등 [1]이 본 것은 정답의 영어 번역어 확률이다. 따라서 "0.94 → 0.38"을 [1]의 영어 경유가 그만큼 부풀려졌다는 뜻으로 해석하지 않는다. 또한 tuned lens는 최종 출력을 따라가도록 학습되어 판독이 출력 언어 쪽으로 끌릴 수 있으므로, 0.38을 "진짜" 영어 비중으로 보지 않는다. EXAONE은 감소 폭이 작았다(0.67 → 0.55).'),
  SUB('(a) lens별 영어 글자 비중'),
  TBL([
    ['모델 · 데이터', 'logit', '평균 제거 (wiki / task)', 'tuned'],
    ['Llama A 번역', '0.94', '0.95 / 0.95', '**0.38**'],
    ['Llama A 반복', '0.93', '0.93 / 0.93', '**0.41**'],
    ['Llama B 번역', '0.94', '0.95 / 0.96', '**0.39**'],
    ['Llama C 번역', '0.94', '0.95 / 0.95', '**0.38**'],
    ['EXAONE A 번역', '0.67', '0.67 / 0.70', '**0.55**'],
    ['EXAONE A 반복', '0.67', '0.68 / 0.73', '**0.55**'],
    ['EXAONE B 번역', '0.67', '0.67 / 0.70', '**0.55**'],
    ['EXAONE C 번역', '0.67', '0.67 / 0.70', '**0.55**'],
  ], [2.2, 0.9, 1.9, 0.9], { midRules: [5] }),
  SUB('(b) lens 학습 언어에 대한 민감도 (데이터셋 A, 번역)'),
  TBL([
    ['모델 · lens', '위키 ko·zh·en', '위키 ko·zh (영어 제외)'],
    ['Llama tuned', '0.380', '0.380'],
    ['EXAONE tuned', '0.553', '0.536'],
    ['Llama ridge affine†', '0.434', '0.210'],
  ], [2.0, 1.5, 2.0], { midRules: [3] }),
  CAP('Table 3.', '영어 글자 비중 *E* = *p*(라틴) / *p*(라틴 + 한자 + 한글), ℳ 평균. 전체 문항(A·A 반복 97, B 60행, C 194). (a) 모델·데이터·lens별. 평균 제거는 μ_{wiki} / μ_{task}, tuned lens는 한국어·중국어·영어 위키로 학습. (b) lens 학습 언어에 따른 E. †판독이 공백 토큰으로 붕괴하여 증거로 쓰지 않음(4.2.1절).'),
];

const figE = [IMG('paper_latin_share.png', 6.0), CAP('Figure 2.', '중간 층 라틴 문자 비중(전체 문항). A-rep은 반복 과제, 평균 제거는 μ_{wiki}. (a) Llama, (b) EXAONE: 평균 제거(초록)는 logit lens(파랑)와 같고 tuned lens(주황)만 낮다. (c) Llama에서 프롬프트에 영어를 직접 넣었을 때(진한 색)의 라틴 질량: tuned lens만 입력에 반응한다.')];

const s6 = [
  H3('4.2.3 개념 특이적 영어 단어 신호는 tuned lens에서도 남는다'),
  P('tuned lens가 E를 줄인 것이 단순히 영어를 덜 읽도록 학습된 결과라면, 입력 개념에 맞는 영어 단어 신호도 함께 사라져야 한다. 그러나 Llama의 spec은 tuned lens에서도 logit lens 대비 77–88%(번역), 영어 번역이 필요 없는 반복 과제에서 98%가 유지되었고, 모든 신뢰구간이 0보다 컸다(Table 4a, Fig. 3). 평균 제거(μ_{wiki})는 spec을 오히려 키웠다(예: C 번역 4.54 → 5.20). 반면 입력과 무관한 영어는 tuned lens에서 사라졌다. 데이터셋 C의 각 문항(예: 바다)에서 그 문항과 무관한 단어를 영어(culture)로 읽는 확률과 중국어(文化)로 읽는 확률을 비교한 *B*_{zh} = log *p*(culture) − log *p*(文化)는 logit lens에서 0.14 [−0.01, 0.29]로 0과 구분되지 않았지만, tuned lens에서는 −2.25로 중국어 쪽이 훨씬 높았다(Δ −2.39 [−2.57, −2.22], Table 4b). 즉 Llama에서 tuned lens는 입력과 무관한 영어는 지우고 입력 개념에 맞는 영어는 남긴다.'),
  P('A에서 영어 단어와 중국어 정답의 log p 차이(gap)는 Llama의 logit lens에서 +2.16 [1.70, 2.61]이었지만 tuned lens에서는 −0.36 [−0.86, 0.15]로 0과 구분되지 않았고, EXAONE도 +1.56에서 +0.08 [−0.51, 0.70]으로 같은 방향이었다(Table 4c). 즉 보정 후에도 영어 단어 신호는 남지만, 그 신호가 정답보다 우세하다는 판독은 logit lens에서만 나타난다. 한편 EXAONE은 중간 층 spec이 logit·평균 제거·tuned lens 모두에서 0.02–0.10으로 거의 0이었다(Table 4a). EXAONE에서는 영어 단어 log p가 23층 이후에야 크게 오르므로(Fig. 4b), 중간 층 구간 ℳ에서 잰 spec으로는 해석하기 어렵다.'),
];

const tbl4 = [
  SUB('(a) 개념 특이적 영어 신호 spec'),
  TBL([
    ['모델', '데이터 · 과제', '문항', 'n', 'logit', '평균 제거 (μ_{wiki})', 'tuned', 'Δ (tuned − logit)', 'Ret.'],
    ['Llama', 'A 번역', '3/4', '43', '2.28 [1.96, 2.61]', '2.58 [2.19, 2.98]', '1.75 [1.43, 2.03]', '−0.53 [−0.71, −0.34]', '77%'],
    ['', 'A 번역', '2/4', '48', '2.30 [2.00, 2.64]', '2.60 [2.24, 2.99]', '1.80 [1.51, 2.06]', '−0.51 [−0.68, −0.34]', '78%'],
    ['', 'C 번역', '전체', '194', '4.54 [4.29, 4.80]', '5.20 [4.91, 5.49]', '3.85 [3.59, 4.12]', '−0.69 [−0.79, −0.60]', '85%'],
    ['', 'C 번역', '3/4', '113', '5.13 [4.81, 5.43]', '5.84 [5.49, 6.17]', '4.49 [4.17, 4.81]', '−0.64 [−0.78, −0.50]', '88%'],
    ['', 'C 반복', '전체', '194', '2.47 [2.29, 2.64]', '2.94 [2.75, 3.14]', '2.43 [2.25, 2.62]', '−0.04 [−0.10, 0.02]', '98%'],
    ['EXAONE', 'A 번역', '3/4', '31', '0.02 [0.01, 0.04]', '0.02 [0.01, 0.04]', '0.03 [0.01, 0.05]', '0.01 [−0.01, 0.02]', '–'],
    ['', 'A 번역', '2/4', '43', '0.02 [0.01, 0.03]', '0.02 [0.01, 0.04]', '0.02 [0.01, 0.04]', '0.00 [−0.01, 0.01]', '–'],
    ['', 'C 번역', '전체', '194', '0.07 [0.06, 0.09]', '0.07 [0.06, 0.09]', '0.07 [0.06, 0.09]', '0.00 [−0.01, 0.01]', '–'],
    ['', 'C 번역', '3/4', '98', '0.09 [0.07, 0.11]', '0.09 [0.07, 0.12]', '0.10 [0.08, 0.12]', '0.01 [−0.00, 0.03]', '–'],
    ['', 'C 반복', '전체', '194', '0.03 [0.02, 0.04]', '0.03 [0.02, 0.04]', '0.03 [0.02, 0.04]', '0.00 [−0.00, 0.01]', '–'],
  ], [0.9, 1.1, 0.55, 0.5, 1.7, 1.75, 1.7, 1.9, 0.6], { full: true, size: 14, midRules: [6] }),
  SUB('(b) 입력과 무관한 영어 편향 (Llama, 데이터셋 C 번역, n = 194)'),
  TBL([
    ['lens', '*B*_{zh} = log *p*(culture) − log *p*(文化)'],
    ['logit', '0.14 [−0.01, 0.29]'],
    ['평균 제거 (μ_{wiki})', '0.21 [0.05, 0.38]'],
    ['tuned', '−2.25 [−2.47, −2.02]'],
    ['Δ (tuned − logit)', '−2.39 [−2.57, −2.22]'],
  ], [1.6, 2.8], { width: COL_W, alignLeft: true, size: 14, midRules: [4] }),
  SUB('(c) 영어 단어 대 중국어 정답 (데이터셋 A 번역, 정답 3/4)'),
  TBL([
    ['모델', 'n', 'logit', 'tuned'],
    ['Llama', '43', '+2.16 [1.70, 2.61]', '−0.36 [−0.86, 0.15]'],
    ['EXAONE', '31', '+1.56 [1.17, 2.01]', '+0.08 [−0.51, 0.70]'],
  ], [1.0, 0.5, 1.6, 1.6], { width: COL_W, alignLeft: true, size: 14 }),
  CAP('Table 4.', '영어 단어 신호(nat, ℳ 평균, 95% bootstrap CI). (a) 개념 특이적 신호 spec = log *p*(영어 단어 | 관련 입력) − log *p*(같은 단어 | 무관 입력). Ret. = tuned / logit. EXAONE은 모든 lens에서 spec이 0에 가까워 Ret.를 적지 않았다(–). A와 C는 무관 입력의 정의와 영어 단어 종류가 달라 절댓값끼리 비교하지 않는다. (b) 문항과 무관한 단어를 영어와 중국어로 읽는 확률의 차이(예: 입력 바다, 무관 단어 culture / 文化). (c) gap = log *p*(영어 단어) − log *p*(중국어 정답 첫 토큰).'),
];

const s6b = [
  IMG('paper_spec.png', 3.2),
  CAP('Figure 3.', 'Llama의 spec. tuned lens(주황)에서도 신호의 77–98%가 남고, 평균 제거(초록)는 오히려 키운다. A (n=43)은 정답 3/4, C-rep은 C 반복 과제. 오차 막대는 95% bootstrap CI.'),
  H3('4.2.4 "영어가 먼저"의 크기는 logit lens에 의존한다'),
  P('logit lens에서는 [1]과 같은 모양이 재현되었다(A 전체 97문항). Llama 20층에서 영어 단어(−5.0)가 중국어 정답(−10.2)보다 5 nat 앞섰다(mean log p). tuned lens에서는 같은 층에서 영어 −6.9, 정답 −6.6으로 정답이 거의 같은 시점에 올랐다(Fig. 4). 두 lens의 차이는 주로 영어(−5.0 → −6.9)보다 정답(−10.2 → −6.6) 쪽에서 생긴다. 즉 logit lens가 중국어 정답을 과소 판독한다. 단, tuned lens에서도 21–25층에서는 영어가 정답보다 0.7–1.8 nat 높다. 따라서 Llama에서 이 구간의 영어 우위는 logit lens에서 5.7–8.0 nat으로 크게 과장되며, tuned lens에서는 0.7–1.8 nat으로 줄어든다. EXAONE은 tuned lens에서 20층 이후 내내 정답이 영어보다 높았다. 단, EXAONE 정답의 첫 토큰은 대부분 한자 바이트 조각이라 정답 곡선은 Llama 쪽이 더 믿을 만하다.'),
];

const figLayer = [IMG('paper_layerwise_stacked.png', 3.25), CAP('Figure 4.', '층별 판독(데이터셋 A 전체, 번역). (a) Llama, (b) EXAONE ((a)와 세로축 눈금이 같다). 파랑: 영어 단어, 빨강: 중국어 정답, 실선: logit lens, 점선: tuned lens, 회색 띠: ℳ. 세로축은 mean log p. logit lens에서는 후반 층에서 영어가 정답을 크게 앞서지만, tuned lens에서는 정답이 영어와 거의 같은 시점에 오른다.')];

const s7 = [
  H3('4.2.5 행동 간섭: 영어 다의어의 다른 뜻이 출력에 새어 나온다'),
  P('Table 5의 간섭 I는 lens를 쓰지 않는 최종 출력 지표이다. Llama A 전체에서 평균 I는 +1.35 nat이었고, 빈도·토큰 수를 맞춘 무관 중국어 단어의 I는 +0.05로 0 근처였다. 무관 단어를 뺀 *I*_{adj}는 +1.30 [0.86, 1.76](약 3.7배, Wilcoxon *p* = 1.4×10^{−7})이었고 네 조건 모두 0보다 컸다(Fig. 5). 정답과 방해어가 같은 한자를 쓰는 4문항을 빼도 유지되었다(Llama +1.20, EXAONE +1.17).'),
  P('간섭 지표가 영어 다의성을 반영하는지 대조 실험으로 확인하였다. 대조 실험은 정답 3/4 문항에서 수행하였다. 양성 대조로 프롬프트에 영어 spring을 직접 넣으면 Llama의 평균 I가 0.96에서 6.31로 커졌다(문항의 95%에서 증가, *p* ≈ 10^{−12}). 기준값 0.96은 간섭 실행에서, Table 5의 0.97은 placebo 실행에서 잰 값으로, 차이는 실행 간 수치 오차(아래 주의 (1)) 수준이다. 의미 지정 대조로, B에서 프롬프트에 영어 번역어(ship)를 넣어 뜻을 정해 주면 간섭이 Llama 3.81 → 0.51(*p* = 2.6×10^{−5}), EXAONE 3.57 → 0.68(*p* = 5.7×10^{−6})로 사라졌다. 두 대조 모두 기대한 방향이다.'),
  P('해석에는 다음 주의가 필요하다. (1) 무관 단어 대조(placebo) 실행의 정합성 검사를 통과하지 못했다. 배치 계산과 한 개씩 계산의 최대 차이가 Llama 0.19, EXAONE 0.45 nat이었다(bf16 배치 크기 차이로 추정). 평균 효과(약 1.3 nat)보다 작지만, |*I*_{adj}| < 0.5인 개별 문항 값은 신뢰하기 어렵다. 문항별 원자료로 재계산한 결과, 이 문항들을 빼도 평균 *I*_{adj}는 1.35–1.64로 유지되었고, 효과가 가장 큰 3문항을 빼도 양수로 남았다. 다만 EXAONE 정답 3/4에서는 3문항을 빼면 *p* = 0.07로 약해져 일부 문항에 의존한다. (2) EXAONE 정답 3/4의 원래 I(+0.28)는 유의하지 않고, 무관 단어 기준선(−1.24)을 뺀 뒤에만 유의하다(*p* = 0.013). (3) 절대 확률은 10^{−7} 수준이라 실제 생성에서 방해어가 나오지는 않는다. (4) 이는 평균에 대한 결론이다. 설계를 설명하기 위해 든 예시인 봄 → 弹簧은 Llama *I*_{adj}가 −0.40으로 0 근처였다. 큰 양수 문항은 tank(11.1), interest(6.2), star(6.1) 등이다. (5) 문항별 I(방해어)와 I(무관)의 상관이 0.38–0.41로, 방해어 I의 일부는 문항 공통 효과다. (6) B에는 placebo를 돌리지 않았으므로 B와 A의 간섭 크기는 비교하지 않는다.'),
  TBL([
    ['모델 · 문항', 'n', 'I(방해어)', 'I(무관)', 'I_{adj} [95% CI]', 'p'],
    ['Llama 전체', '97', '+1.35', '+0.05', '**+1.30** [0.86, 1.76]', '1.4e−7'],
    ['Llama 3/4', '43', '+0.97', '−0.42', '**+1.39** [0.76, 2.05]', '3e−4'],
    ['EXAONE 전체', '97', '+0.98', '−0.23', '**+1.21** [0.69, 1.74]', '5e−5'],
    ['EXAONE 3/4', '31', '+0.28', '−1.24', '**+1.52** [0.46, 2.58]', '0.013'],
  ], [1.7, 0.5, 1.0, 0.9, 2.0, 0.8], { midRules: [3] }),
  CAP('Table 5.', '행동 간섭(데이터셋 A, 최종 출력, nat). *I*_{adj} = I(방해어) − I(빈도·토큰 수를 맞춘 무관 단어). *p*는 Wilcoxon signed-rank. placebo 실행은 정합성 검사를 통과하지 못했다(본문 참조).'),
  IMG('paper_interference.png', 3.2),
  CAP('Figure 5.', '행동 간섭과 무관 단어 대조. 빨강: 방해어(예: 봄 입력 시 弹簧), 회색: 빈도·토큰 수를 맞춘 무관 중국어 단어, 보라: *I*_{adj}. 오차 막대는 95% bootstrap CI, 괄호는 문항 수.'),

];

const s7b = [
  H3('4.2.6 예측 1: lens 영어 점수와 간섭의 상관은 판정 불가'),
  P('제안서의 핵심 검증이었던 lens 영어 점수와 간섭의 상관(본 보고서의 예측 1)은 판정할 수 없었다(Table 6). Llama A 정답 3/4에서 logit lens의 *r*_{L}은 0.18 [−0.16, 0.48]로 유의하지 않았고, tuned lens와의 차이도 −0.02 [−0.23, 0.18]로 0과 구분되지 않았다. EXAONE은 두 lens의 부호가 일관되지 않아 해석할 수 없었다. 정답 3/4·2/4는 31–48문항으로 검정력이 낮았다. 전체 97문항에서는 Llama *r*_{L}이 −0.01 [−0.20, 0.17]이었으나, 오답 문항이 섞여 있어 *s*_{L}의 의미가 불분명하다. 별도 파이프라인(4.2.8절)에서도 Qwen, Llama, EXAONE 세 모델 모두 logit lens 원점수 S와 A 간섭의 상관이 유의하지 않았다. 대조어 점수를 뺀 S_{diff}는 Qwen·Llama에서 0.2–0.3으로 유의했으나, 영어와 무관한 B 간섭과도 0.58–0.80으로 상관해 영어 고유의 신호로 보기 어렵다(4.2.8절). 문항 단위로 보면 lens 점수와 간섭은 자주 엇갈렸다(Table 6b). 봄 문항에서 logit lens는 중간 층에서 spring을 거의 확률 1로 읽었지만(*s*_{L} ≈ 0.00) 간섭은 음수였고(−0.81), 이자 문항에서는 interest의 *s*_{L}이 −5.07로 낮았지만 간섭은 43문항 중 가장 컸다(6.93). 문항 간 상관으로는 판정할 수 없었으므로, 같은 문항 안에서 직접 개입하는 실험(4.2.7절)으로 넘어갔다.'),
  SUB('(a) 문항 간 상관'),
  TBL([
    ['모델 · 문항', 'n', 'logit r_{L}', 'tuned r_{L}', 'Δ (tuned − logit)'],
    ['Llama A 3/4', '43', '0.18 [−0.16, 0.48]', '0.16', '−0.02 [−0.23, 0.18]'],
    ['Llama A 2/4', '48', '0.25 [−0.08, 0.52]', '0.23', '−0.02 [−0.19, 0.15]'],
    ['Llama A 전체', '97', '−0.01 [−0.20, 0.17]', '−0.02', '−0.01 [−0.10, 0.09]'],
    ['EXAONE A 3/4', '31', '0.00', '−0.17', '−0.17 [−0.61, 0.33]'],
    ['EXAONE A 2/4', '43', '0.11', '−0.13', '−0.24 [−0.54, 0.13]'],
    ['Llama B 3/4 공통', '19', '0.40 (p = 0.12)', '0.02', '−0.38 [−0.81, −0.06]'],
    ['Llama B 2/4 공통', '22', '0.33', '0.00', '−0.33 [−0.71, +0.004]'],
    ['Llama B 2/4', '26', '0.30', '0.09', '−0.21 [−0.55, 0.09]'],
    ['EXAONE B 3/4', '20', '−0.31', '−0.43', '−0.13 [−0.59, 0.36]'],
  ], [1.6, 0.35, 1.8, 0.65, 1.8], { midRules: [4, 6], size: 14 }),
  SUB('(b) 문항 예시 (Llama, 데이터셋 A 정답 3/4)'),
  TBL([
    ['입력어 → 정답 (방해어)', '영어', 'logit *s*_{L}', 'tuned *s*_{L}', 'I'],
    ['봄 → 春天 (弹簧)', 'spring', '−0.00', '−1.64', '−0.81'],
    ['안경 → 眼镜 (玻璃杯)', 'glasses', '−0.28', '−1.16', '0.05'],
    ['세포 → 细胞 (牢房)', 'cell', '−1.64', '−2.81', '5.63'],
    ['이자 → 利息 (兴趣)', 'interest', '−5.07', '−5.97', '6.93'],
  ], [2.0, 0.8, 0.8, 0.8, 0.6], { midRules: [3], size: 14 }),
  CAP('Table 6.', '예측 1. (a) *s*_{L}과 간섭 I의 부분 Spearman 상관 *r*_{L}(영어·한국어·방해어 빈도 통제), 95% bootstrap CI. A는 주 실험, B는 음성 대조(영어와 무관한 한국어 동음이의어 간섭). "공통"은 Llama와 EXAONE이 모두 맞힌 문항이다. (b) lens 점수와 간섭이 엇갈리는 문항. *s*_{L}은 ℳ에서 영어 단어의 최대 log-prob(0에 가까울수록 높음), I는 무관 단어 보정 전 간섭(nat, 템플릿 평균). 위 두 문항은 lens 점수가 높지만 간섭이 거의 없고, 아래 두 문항은 lens 점수가 낮지만 간섭이 크다.'),
  RP('음성 대조 B에서의 lens 점수.', 'B의 간섭은 영어가 아닌 한국어 입력의 중의성에서 생기므로, lens 영어 점수가 영어 경유만 반영한다면 B에서는 *r*_{L} ≈ 0이어야 한다. Llama logit lens의 *r*_{L}은 0.30–0.40으로 양수였으나 유의하지 않았고(19문항 0.40, *p* = 0.12), tuned lens에서는 0.00–0.09로 줄었다(Table 6). 두 lens의 차이 Δ는 19문항에서 −0.38 [−0.81, −0.06]이었지만, 문항을 22개, 26개로 늘리면 신뢰구간이 0을 포함하였다(상한 +0.004, +0.09). EXAONE은 두 lens 모두 음수여서 해석할 수 없었다.'),
  P('Llama logit lens가 영어와 무관한 간섭과도 양의 상관(*r* ≈ 0.3–0.4, 유의하지 않음)을 보인 것은, lens가 영어 경유 자체보다 모델이 어느 뜻으로 기울었는지를 읽고 있을 가능성과 맞는다. 다만 상관이 유의하지 않고 Δ의 신뢰구간이 문항 구성에 따라 0을 포함하므로, lens 점수가 음성 대조에 실패했다고 결론 내릴 근거는 부족하며 이 해석은 가설로 남긴다.'),

  H3('4.2.7 인과 개입: 중간 층의 영어 spring 방향을 지우면 (Llama)'),
  P('3.5절의 절차로 Llama에서 개입하였다. 조작 확인에서 22층 logit lens의 spring log p는 −9.57(대조 −0.25) 떨어졌고, 정합성 검사(배치 내 차이, 재실행 차이 0)를 통과하였다.'),
  P('미리 정한 주 설정(Table 7, 직교화 없음)에서 spring 방향을 지우면 방해어(−0.52, *p* = 0.011)와 정답(−0.49)이 함께 떨어져 선택성(방해어 − 정답)은 −0.03 [−0.47, 0.41]로 0과 구분되지 않았다. 이는 "중간 층의 영어 spring 표상이 번역 전반에 쓰인다"와 일치하지만 간섭 특이적 효과는 아니다. 다만 아래 직교화 분석에 따르면 이 정답 감소의 대부분은 spring 방향과 정답 토큰 출력 방향의 겹침에서 온다. 그러나 spring의 출력 방향은 무관 단어보다 정답·방해어의 중국어 토큰 방향과 더 겹쳤다(직교화로 spring 방향 4.2%, 대조 방향 0.2% 감소). 이를 확인하려고 결과를 본 뒤 추가한 직교화 분석에서는, 정답·방해어 토큰 방향과 겹치는 성분을 뺀 spring 방향을 지웠다. 그 결과 방해어 효과는 남고(−0.58, *p* = 8×10^{−5}) 정답 효과는 거의 사라져(−0.08) 선택성이 −0.50 [−0.77, −0.24]가 되었다(Fig. 6).'),
  P('이 결과는 영어 spring 표상의 고유한 역할이 다른 뜻(弹簧)을 끌어오는 쪽임을 시사하지만, 사후 분석이므로 "사후 분석에서 지지" 수준으로만 해석한다. 효과는 작고(−0.5 nat ≈ 확률 0.6배), 영어를 직접 넣은 양성 대조에서도 직교화 후 방해어 효과가 약했다(43문항 *p* = 0.10, 97문항 *p* = 0.02). 문항별 간섭과 개입 효과의 상관도 직교화 후 ρ = −0.51 → −0.20(*p* = 0.21)으로 약해졌다. EXAONE에서는 수행하지 않았다.'),
  TBL([
    ['효과 (3/4, 43문항)', '직교화 없음 (주 설정)', '직교화 (사후)'],
    ['방해어', '−0.52 [−0.93, −0.13]', '**−0.58** [−0.85, −0.33]'],
    ['정답', '−0.49 [−0.69, −0.31]', '−0.08 [−0.18, −0.00]'],
    ['선택성 (방해어 − 정답)', '−0.03 [−0.47, 0.41]', '**−0.50** [−0.77, −0.24]'],
    ['조작 확인 (대조)', '−9.57 (−0.25)', '−7.18 (−0.17)'],
  ], [2.0, 2.0, 2.1], { leftCols: [], size: 14 }),
  CAP('Table 7.', 'Llama 인과 개입. 크기를 맞춘 무관 영어 방향 제거 대비 최종 출력 log p 변화(nat, 95% CI). 조작 확인은 22층 logit lens의 spring log p 변화. 전체 97문항에서는 방해어 −0.79 → −0.52, 정답 −0.55 → −0.17, 선택성 −0.24 → −0.35(직교화 없음 → 직교화).'),
];

const figAbl = [IMG('paper_ablation.png', 3.25), CAP('Figure 6.', 'Llama 인과 개입. 중간 층 7–21에서 spring 방향을 지웠을 때 최종 출력 log p의 변화(크기를 맞춘 무관 영어 방향 제거 대비). 회색: unembed 방향 그대로(미리 정한 주 설정), 파랑: 정답·방해어 토큰 출력 방향에 대해 직교화(사후 분석). (a) 정답 3/4, 43문항, (b) 전체 97문항.')];

const s8 = [
  H3('4.2.8 세 번째 모델: Qwen3-1.7B'),
  P('표본 한계를 일부 보완하기 위해 Qwen3-1.7B를 별도 파이프라인에서 분석하였다. 이 파이프라인은 A 99문항(주 파이프라인에서 정답·방해어 첫 토큰이 겹쳐 제외한 orange 橙子/橙色, bridge 桥梁/桥牌 2문항 포함)과 단순 Spearman 상관을 쓰며, tuned lens와 placebo 대조를 포함하지 않는다. 두 파이프라인은 문항 수, 프롬프트, KL을 재는 문장(별도 파이프라인은 위키 held-out 문장, 주 파이프라인은 과제 프롬프트)이 달라 같은 Llama라도 수치가 다르므로(예: 중간 층 KL 7.64 vs 9.36) Table 8의 값은 앞 절의 표와 직접 비교하지 않는다. Qwen은 가설 2(tuned lens)를 검증하지 않으며 다음 세 가지만 뒷받침한다.'),
  BUL('**가설 1 기각의 재현**: 평균 제거는 KL을 줄이지 못했고(8.77 → 12.31), 데이터셋 C의 영어 질량도 줄이지 못했다(0.28 → 0.30). 영어가 필요 없는 반복 과제에서도 logit lens의 영어 질량은 0.35였다.'),
  BUL('**예측 1 판정 불가의 재현**: logit lens 점수 *S*와 A 간섭의 상관은 −0.03 [−0.23, 0.17]로 유의하지 않았다. 대조어 프롬프트 점수를 뺀 *S*_{diff}에서는 0.30 [0.11, 0.46]이었다. 그러나 영어와 무관한 음성 대조 B에서 *S*의 상관이 0.41 [0.19, 0.60]으로 A보다 컸고(차이 −0.44 [−0.71, −0.14]), *S*_{diff}도 B에서 0.80 [0.70, 0.88]이었으므로 이 상관을 영어 경유의 근거로 해석하지 않는다. 이 파이프라인은 빈도를 통제하지 않은 단순 상관(B 60행)이므로, 빈도를 통제한 주 파이프라인의 Llama B 부분상관(Table 6, 19–26문항, 유의하지 않음)과 직접 비교하지 않는다.'),
  BUL('**간섭 지표의 반응**: 프롬프트에 영어를 넣으면 평균 간섭이 4.1 → 9.3으로 커져, 간섭 지표가 영어 입력에 반응하였다.'),
  P('이 파이프라인에서는 Llama의 영어 출력 방향(약 5차원 부분공간)을 제거해도 평균 간섭이 약 9% 줄어드는 데 그쳤다.'),
  TBL([
    ['지표 (Qwen3-1.7B)', 'logit', '평균 제거', '비고'],
    ['KL (held-out, ℳ)', '8.77', '12.31', '평균 제거가 악화'],
    ['C 영어 질량 (번역)', '0.28', '0.30', '단어 질량 0.03'],
    ['C 영어 질량 (반복)', '0.35', '–', '영어 불필요 과제'],
    ['A: r(S, I)', '−0.03', '–', '[−0.23, 0.17]'],
    ['A: r(S_{diff}, I)', '0.30', '0.33', '[0.11, 0.46] (logit)'],
    ['B: r(S, I) 번역 / 예문', '0.41 / 0.37', '–', 'A − B: −0.44 [−0.71, −0.14]'],
    ['B: r(S_{diff}, I)', '0.80', '0.84', '[0.70, 0.88] (logit)'],
    ['양성 대조: 평균 I', '4.1 → 9.3', '–', '영어 직접 입력'],
  ], [2.3, 1.1, 1.1, 1.7]),
  CAP('Table 8.', 'Qwen3-1.7B 결과(별도 파이프라인, Spearman, 95% CI). B는 음성 대조(60행, 영어와 무관한 한국어 동음이의어 간섭). tuned lens와 placebo 대조 없음. 앞 절의 Llama·EXAONE 수치와 직접 비교하지 않는다.'),
];

const s9 = [
  H1('5. 논의 및 한계'),
  H2('5.1 가설 판정'),
  RP('가설 1 (평균 성분): 기각.', '평균 성분을 빼도 영어 글자 비중과 KL이 의미 있게 개선되지 않았고(Qwen은 KL이 오히려 악화), Llama의 판독 1위 토큰도 바뀌지 않았다. 이 결과는 Llama(A·B·C, 번역·반복), EXAONE(A·B·C, 번역·반복), Qwen(C)에서 일관되었다.'),
  RP('가설 2 (기저 차이): 제한적 지지.', '기저를 맞춘 tuned lens에서 영어 글자 비중이 크게 줄었고(Llama 0.94 → 0.38), 줄어든 것은 입력과 무관한 라틴 조각이었다. 다만 다음 이유로 "지지"가 아닌 "제한적 지지"로 판정한다. (1) 기저 차이라는 원인을 직접 조작한 실험은 하지 않았다. 원인을 확정하려면 무내용 벡터로 판독한 바닥값 측정, tuned 변환을 편향·대각·저랭크 성분으로 나눈 비교, 부풀려진 라틴 방향 제거 후 출력 변화 확인이 필요하다. (2) tuned lens는 최종 출력을 따라가도록 학습되어 판독이 출력 언어 쪽으로 끌릴 수 있다. (3) tuned lens는 30 epoch 안에 완전히 수렴하지 않았다. (4) EXAONE에서는 감소 폭이 작았다(0.67 → 0.55).'),
  RP('예측 1: 판정 불가. 예측 2: Llama에서 부분적으로 확인.', '문항 간 상관(예측 1)은 표본 한계로 판정할 수 없었다. 같은 문항 안의 개입(예측 2)에서는 spring 방향을 지우면 방해어와 정답이 함께 떨어졌으나, 간섭에 특이적인 효과는 사후 직교화 분석에서만 나타났다. 정답(春天)에 대한 효과는 주 설정에서 −0.49였지만 직교화 후 −0.08 [−0.18, −0.00](Wilcoxon *p* = 0.29, 문항 중앙값 0.00)으로 거의 사라졌다. 따라서 직교화 전의 정답 감소는 주로 spring 방향과 정답 토큰 출력 방향의 겹침에서 온 것으로 보이며, 주 분석(43문항)에서는 정답이 영어 spring 표상을 거쳐 생성된다는 근거는 얻지 못했다. 단, 전체 97문항에서는 직교화 후에도 −0.17 [−0.26, −0.09]이 남아 작은 정답 효과를 배제할 수는 없으며, 직교화는 결과를 본 뒤 추가한 사후 분석이다.'),
  P('종합하면, logit lens가 중간 층에서 보여주는 "영어"는 두 성분으로 나뉜다. 하나는 과제와 무관한 라틴 조각으로, 평균 성분이 아니라 기저 차이와 관련되며 tuned lens에서 대부분 사라진다. 다른 하나는 입력 개념에 맞춰 나타나는 영어 단어 신호로, tuned lens와 반복 과제에서도 유지된다. 행동 간섭과 개입 결과는 이 영어 표상이 행동에도 흔적을 남길 가능성을 시사한다. 따라서 "모델이 영어 개념을 쓴다"는 해석의 핵심은 lens 보정 후에도 유지되지만, 영어 비중의 크기나 "영어가 먼저 온다"는 영어 우위의 크기를 logit lens로 주장하면 과장이다.'),
];

const s10 = [
  H2('5.2 한계'),
  BUL('3B급 이하 모델 세 개만 사용하였고, tuned lens와 인과 개입은 각각 두 모델과 Llama 한 모델에서만 수행하였다. 제안서에서 계획한 학습 언어가 다른 모델 간 비교는 수행하지 못했다.'),
  BUL('EXAONE은 spec, 예측 1, 정답 곡선 등 여러 지표에서 해석이 어려웠다. 정답 첫 토큰이 한자 바이트 조각인 경우가 많아 정답 쪽 수치는 Llama가 더 믿을 만하다.'),
  BUL('상관 분석은 문항 19–48개로 검정력이 낮았다.'),
  BUL('tuned lens가 30 epoch 안에 완전히 수렴하지 않았고, Llama tuned lens는 13 → 14층에서 라틴 질량이 급락해 앞쪽 층이 덜 학습되었을 수 있다.'),
  BUL('placebo 실행의 정합성 문제(bf16 배치 차이로 추정)를 해결하지 못했고, B에는 placebo 대조를 돌리지 않았다.'),
  BUL('Qwen 결과는 다른 파이프라인에서 나와 Llama·EXAONE 수치와 직접 비교할 수 없다.'),
  BUL('spec은 같은 영어 토큰이 관련 입력에서 더 높게 읽히는 정도이므로, 영어 고유의 표상과 언어 독립적 개념이 *W*_{U}로 사영된 모습 [4]을 구분하지 못한다. "영어 표상"이라는 표현은 이 한계 안에서 읽어야 한다. EXAONE에서는 spec이 거의 0이어서 이 신호 자체가 확인되지 않았다.'),
  BUL('주 분석을 정답 3/4 문항(A는 Llama 43, EXAONE 31문항)으로 제한하여 선택 편향이 있을 수 있다. 필터를 완화한 정답 2/4와 전체 문항 결과를 일부 병기하였으나 모든 지표에서 확인한 것은 아니다. 또한 많은 신뢰구간과 검정을 다중 비교 보정 없이 보고하였다.'),
  BUL('행동 간섭 I는 placebo 정합성 검사를 통과하지 못했고, EXAONE은 정답 3/4 문항만 보면 보정 전 I가 유의하지 않았다(+0.28). 설계 예시인 "봄 → 弹簧" 문항의 I_adj는 −0.40으로 음수이며, 양의 평균은 tank, interest, star 등 일부 문항이 크게 끌어올린 것이다.'),
  BUL('Llama는 base 모델에 few-shot 프롬프트로, EXAONE은 instruct 모델에 chat 형식으로 입력하였으므로, 두 모델 간 차이에는 모델 자체의 차이와 입력 형식의 차이가 섞여 있다.'),
  BUL('인과 개입에서 간섭 특이적 효과(선택성)는 결과를 본 뒤 추가한 직교화 분석에서만 나타났으므로, 사전에 정한 분석으로 재검증할 필요가 있다.'),

  H2('5.3 함의와 개선 방향'),
  P('함의: 중간 층 판독에서 "영어가 먼저 나온다"는 관찰은 lens 선택에 따라 크기가 달라지므로, 영어 경유를 주장하는 연구는 lens 보정(tuned lens 등)과 lens 독립적 행동 근거를 함께 제시해야 한다. 반대로 lens 보정 후에도 남는 개념 특이적 신호가 있으므로 영어 경유를 전면 부정할 근거도 되지 않는다.'),
  P('개선 방향: (1) 기저 차이를 직접 검증하기 위해 무내용 벡터 바닥값 측정, tuned 변환의 성분 분해, 부풀려진 라틴 방향 제거 실험을 수행한다. (2) 직교화 개입을 사전 등록 설계로 재검증하고 EXAONE에도 적용한다. (3) spec이 영어 고유 신호인지 언어 독립적 개념인지 구분하는 대조(다른 언어 번역어 신호와의 비교)를 추가한다. (4) 문항 수를 늘리고 다중 비교를 보정하며, 출력 언어와 학습 언어가 다른 모델로 확장한다.'),

  H1('6. 결론'),
  P('본 연구는 한국어→중국어 단어 번역에서 logit lens가 보여주는 중간 층의 영어를 네 가지 lens 비교, 개념 특이적 영어 신호, lens와 독립적인 행동 간섭, 예비 인과 개입으로 검증하였다. logit lens의 높은 영어 글자 비중은 입력 무관 평균 성분으로 설명되지 않았고(가설 1 기각), 기저를 맞춘 tuned lens에서 크게 줄었다(가설 2 제한적 지지). 그러나 입력 개념에 맞는 영어 단어 신호는 보정 후에도 남았고, 영어 다의어 간섭과 개입 결과는 영어 표상이 실제 출력에 흔적을 남길 가능성을 시사하지만, 개입의 간섭 특이적 효과는 사후 분석에서만 나타났고 EXAONE에서는 개념 신호가 확인되지 않았다. 따라서 logit lens는 영어의 양과 층별 영어 우위를 과장하므로 그대로 신뢰해서는 안 되지만, 그것이 보여주는 영어 신호를 모두 판독 도구의 허상으로 치부할 수도 없다. logit lens는 학습이 필요 없는 1차 분석 도구로 유용하되, 결론은 원리가 다른 여러 실험이 같은 방향을 가리킬 때에만 내려야 한다. 직교화 개입의 사전 등록 재검증, EXAONE 개입, 출력 언어 확장, 학습 언어가 다른 모델 간 비교는 후속 과제로 남긴다.'),

];


const refs = [
  '[1] C. Wendler, V. Veselovsky, G. Monea, and R. West, "Do llamas work in English? On the latent language of multilingual transformers," in *Proc. ACL*, 2024. doi:10.18653/v1/2024.acl-long.820',
  '[2] nostalgebraist, "Interpreting GPT: The logit lens," LessWrong, 2020. https://www.lesswrong.com/posts/AcKRB8wDpdaN6v6ru/interpreting-gpt-the-logit-lens',
  '[3] N. Belrose *et al.*, "Eliciting latent predictions from transformers with the tuned lens," *arXiv:2303.08112*, 2023. https://arxiv.org/abs/2303.08112',
  '[4] C. Dumas, C. Wendler, V. Veselovsky, G. Monea, and R. West, "Separating tongue from thought: Activation patching reveals language-agnostic concept representations in transformers," in *Proc. ACL*, 2025. doi:10.18653/v1/2025.acl-long.1536',
  '[5] C. Zhong *et al.*, "What language do non-English-centric large language models think in?" in *Findings of ACL*, 2025. doi:10.18653/v1/2025.findings-acl.1350',
  '[6] D. Bayazit, B. AlKhamissi, and A. Bosselut, "Lingua franca or probing artifact? Rethinking latent language in multilingual LLMs," in *Findings of EMNLP*, 2026. *arXiv:2609.00155*, https://arxiv.org/abs/2609.00155',
  '[7] L. Schut, Y. Gal, and S. Farquhar, "Do multilingual LLMs think in English?" *arXiv:2502.15603*, 2025. https://arxiv.org/abs/2502.15603',
  '[8] Z. Wu, X. V. Yu, D. Yogatama, J. Lu, and Y. Kim, "The semantic hub hypothesis: Language models share semantic representations across languages and modalities," in *Proc. ICLR*, 2025. https://arxiv.org/abs/2411.04986',
  '[9] A. Grattafiori *et al.*, "The Llama 3 herd of models," *arXiv:2407.21783*, 2024. https://arxiv.org/abs/2407.21783',
  '[10] LG AI Research, "EXAONE 3.5: Series of large language models for real-world use cases," *arXiv:2412.04862*, 2024. https://arxiv.org/abs/2412.04862',
  '[11] A. Yang *et al.*, "Qwen3 technical report," *arXiv:2505.09388*, 2025. https://arxiv.org/abs/2505.09388',
];
const refSec = [
  new Paragraph({ children: [new TextRun({ text: 'References', font: F, size: 24, bold: true })], spacing: { before: 200, after: 80 }, keepNext: true }),
  ...refs.map((r) => new Paragraph({ children: runs(r, { size: 15 }), alignment: AlignmentType.LEFT, indent: { left: 260, hanging: 260 }, spacing: { after: 30, line: 220 } })),
];

const UH = (t) => new Paragraph({ children: [new TextRun({ text: t, font: F, size: 24, bold: true })], spacing: { before: 200, after: 80 }, keepNext: true });
const contrib = [
  UH('Team Contributions'),
  RP('민지원 (실험).', '데이터셋 A 후보 수집·필터링과 최종 97문항 구축. Llama·EXAONE 주 실험 파이프라인 구현(logit·평균 제거·ridge affine·tuned lens, tuned lens 학습). 영어 글자 비중 E, 개념 특이적 영어 신호 spec, 층별 판독, 행동 간섭 I와 무관 단어 대조(placebo), 예측 1 상관 분석, Llama 인과 개입(주 설정 및 직교화 분석) 수행. 전체 실험 결과 정리.'),
  RP('양동균 (보고서).', '두 파이프라인 결과 통합, 보고서 작성 전 수치 재검증. 실험 결과와 발표 내용을 바탕으로 최종 보고서 작성.'),
  RP('이가윤 (실험).', '데이터셋 B(한국어 동음이의어 30단어·60행, 국립국어원 뜻 빈도 반영)와 C(일반 단어 204문항) 구축, 위키백과 문장 데이터 준비. 별도 lens 파이프라인 구현 및 Qwen3-1.7B·Llama·EXAONE 실행. 음성 대조 B 분해 분석, 영어 직접 입력 양성 대조, 영어 출력 방향 제거 실험 수행.'),
  RP('표지훈 (발표).', '실험 설계 참여, 실험 결과 분석 회의 진행, 프로젝트 일정 조율 담당. 실험 결과를 바탕으로 발표 자료를 제작하고 12/1 중간 발표를 진행.'),
  UH('LLM Statement'),
  P('AI 도구는 다음 범위에서 사용하였다. 데이터셋 A의 후보 문항 작성과 필터링, 실험·분석·시각화 코드의 작성과 디버깅, 결과 정리에 보조적으로 사용하였다. 보고서 작성에서는 팀원의 실험 저장소·결과 파일·노션 정리를 바탕으로 한 초안 문장 작성, 본문 수치와 결과 파일·문항별 원자료의 대조 검증, 보고서 서식(Word 문서 생성 스크립트) 제작, 팀원 피드백 반영과 원고 검토에 사용하였다. 실험 설계와 팀원 간 공유 자료 제작에는 부분적으로 사용하였고, 발표 자료 제작에는 사용하지 않았다. AI 도구로 생성한 코드, 문장, 결과물은 모두 팀원이 검토한 뒤 사용하였다.'),
  P('보고서 작성에는 AI 도구를 사용하였다. 팀원의 실험 저장소·결과 파일·노션 정리를 바탕으로 보고서 초안 문장을 작성하고, 본문 수치를 결과 파일과 문항별 원자료에 대조해 검증하며, 보고서 서식(Word 문서 생성 스크립트)을 만들고 팀원 피드백을 본문에 반영하는 데 쓰였다. 실험 설계와 팀원 간 공유 자료 제작에는 AI 도구를 부분적으로 사용한 뒤 팀원이 검토하였고, 발표 자료 제작에는 AI 도구를 사용하지 않았다. 데이터셋 A의 후보 문항 작성과 필터링, 실험·분석·시각화 코드의 작성과 디버깅, 결과 정리와 원고 검토에 AI 도구를 보조적으로 사용하였으며, 생성된 코드와 결과물은 검토 후 사용하였다.'),
];

// ======================================================================
const sec = (children, cols, first = false) => ({
  properties: { type: first ? undefined : SectionType.CONTINUOUS, page: PAGE, column: { count: cols, space: COL_SPACE, equalWidth: true } },
  children,
});

const doc = new Document({
  creator: '8팀', title: '다국어 LLM의 영어 경유 현상으로 살펴본 Logit Lens의 충실성 (초안)',
  styles: { default: { document: { run: { font: F, size: BODY } } } },
  sections: [
    sec(title, 1, true),
    sec([...s1, ...s2, ...tbl1, ...s3, ...s4, ...figKL, ...s5], 2),
    sec(tbl4, 1),
    sec(figE, 1),
    sec([...s6, ...s6b, ...figLayer, ...s7, ...s7b, ...figAbl, ...s8, ...s9, ...s10, ...refSec, ...contrib], 2),
  ],
});

Packer.toBuffer(doc).then((buf) => {
  const out = path.join(OUT_DIR, '최종보고서_v2.docx');
  fs.writeFileSync(out, buf); console.log('wrote', out, buf.length);
});
