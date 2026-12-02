// AI 분류: 제목·출처·본문 요약·대표 이미지를 Claude에 보내 부스 종류를 고릅니다.
// ANTHROPIC_API_KEY가 없으면 수집기가 이 단계를 건너뜁니다(키워드 분류만 사용).
import { resolveCategory } from '../lib/library.mjs';

export const AI_MODEL = 'claude-opus-5-5';

// 기본 카테고리 설명. 사이트에서 이름을 바꾸거나 새로 만든 카테고리는 이름만 전달합니다.
const DESCRIPTIONS = {
  목공부스: '목재·합판으로 현장에서 짜서 도장/시트로 마감한 맞춤 디자인 부스. 곡면·단차·자유로운 형태, 매끈한 벽면.',
  블럭부스: '규격 블럭(조립식 모듈 패널)을 쌓거나 끼워 만든 재사용 부스. 벽면에 일정한 모듈 줄눈·격자가 보임.',
  기본부스: '옥타놈 등 알루미늄 기둥·보 + 흰 패널의 조립식 쉘스킴 부스, 또는 텐션 패브릭(SEG 등) 위주 부스.',
  트러스부스: '알루미늄 트러스 구조물이 부스의 주된 뼈대이거나 상부 구조로 크게 드러남.',
  컨퍼런스: '부스가 아니라 학회·세미나·포럼의 무대, 등록데스크, 포토월 등 행사장 연출.',
  '복합·기타': '두 가지 이상 공법이 비슷한 비중으로 섞였거나, 허니콤보드·팝업스토어·박물관 전시처럼 위 종류에 들지 않는 사례.',
  미분류: '정보가 부족해 판단할 수 없음.',
  정보성: '시공 사례가 아니라 견적·선택 방법·체크리스트 같은 정보 글.',
};

export function systemPrompt(categories) {
  const lines = categories.map((c) => `- ${c}: ${DESCRIPTIONS[c] || '(사용자가 만든 카테고리)'}`);
  return [
    '너는 전시 부스 시공 방식을 분류하는 전문가다. 레퍼런스 하나를 보고 아래 카테고리 중 하나를 고른다.',
    '',
    lines.join('\n'),
    '',
    '판단 기준:',
    '- 사진이 있으면 사진의 구조·마감을 가장 중요하게 본다. 제목의 키워드는 보조 근거다.',
    '- 제목에 "목공부스/패브릭부스 특징" 같은 일반 소개만 있고 사례 사진이 애매하면 confidence를 낮춘다.',
    '- 사진 없이 제목만으로 공법이 분명하지 않으면 미분류 + low.',
    '- confidence: high = 사진이나 제목에서 공법이 분명함, medium = 그럴 가능성이 높음, low = 추측.',
    '- reason은 한국어 한 문장(40자 이내)으로 근거만 쓴다.',
  ].join('\n');
}

function imageMediaType(buf) {
  if (buf.length > 3 && buf[0] === 0xff && buf[1] === 0xd8) return 'image/jpeg';
  if (buf.length > 8 && buf.slice(0, 8).toString('hex') === '89504e470d0a1a0a') return 'image/png';
  if (buf.length > 12 && buf.slice(0, 4).toString() === 'RIFF' && buf.slice(8, 12).toString() === 'WEBP') return 'image/webp';
  if (buf.length > 6 && buf.slice(0, 3).toString() === 'GIF') return 'image/gif';
  return '';
}

// 이미지를 직접 받아 base64로 보냄(핫링크 차단 사이트도 수집기 UA로는 받을 수 있음). sharp가 있으면 768px JPEG로 줄임.
async function imageBlock(url, { fetchImage, sharp }) {
  if (!url) return null;
  try {
    let buf = await fetchImage(url);
    if (sharp) buf = await sharp(buf, { failOn: 'none' }).rotate().resize(768, 768, { fit: 'inside', withoutEnlargement: true }).jpeg({ quality: 80 }).toBuffer();
    const media_type = imageMediaType(buf);
    if (!media_type || buf.length > 4.5 * 1024 * 1024) return null;
    return { type: 'image', source: { type: 'base64', media_type, data: buf.toString('base64') } };
  } catch {
    return null;
  }
}

async function pool(list, n, fn) {
  let i = 0;
  await Promise.all(Array.from({ length: Math.min(n, list.length) }, async () => { while (i < list.length) { const k = i++; await fn(list[k], k); } }));
}

// 분류 대상: 이번에 새로 들어온 자료 먼저, 그다음 '검토 필요' 자료. 직접 정리한 자료·최근에 시도한 자료는 제외
export function pickTargets(lib, { addedIds = new Set(), limit = 60, now, retryDays = 30 } = {}) {
  const retryMs = retryDays * 86400000;
  return lib.items
    .filter((x) => !x.deleted && !x.manual && (addedIds.has(x.id) || x.review) && (addedIds.has(x.id) || !x.aiTriedAt || Date.parse(now) - Date.parse(x.aiTriedAt) > retryMs))
    .sort((a, b) => (addedIds.has(b.id) ? 1 : 0) - (addedIds.has(a.id) ? 1 : 0))
    .slice(0, limit);
}

// result: { category, confidence, reason } → 자료에 반영. high면 확정, medium이면 카테고리만 바꾸고 검토 유지
export function applyAiResult(x, result, lib, now) {
  x.aiTriedAt = now;
  if (!result || !lib.categories.includes(result.category)) return false;
  x.aiConfidence = result.confidence;
  x.aiReason = String(result.reason || '').slice(0, 80);
  if (result.confidence === 'low') return false;
  const cat = resolveCategory(result.category, lib.categoryAliases, lib.categories);
  const changed = x.category !== cat || x.review !== (result.confidence !== 'high');
  x.category = cat;
  x.review = result.confidence !== 'high';
  x.categoryFrom = 'ai';
  return changed;
}

// client: new Anthropic() 같은 SDK 클라이언트. zodFormat: SDK의 betaZodOutputFormat(스키마) 결과
export async function classifyWithAi(lib, { client, outputFormat, fetchImage, sharp = null, addedIds, limit = 60, now, log = console.log, concurrency = 4 }) {
  const targets = pickTargets(lib, { addedIds, limit, now });
  if (!targets.length) return { tried: 0, changed: 0, errors: [] };
  const system = systemPrompt(lib.categories);
  let changed = 0;
  let stop = null;
  const errors = [];
  await pool(targets, concurrency, async (x) => {
    if (stop) return;
    const img = await imageBlock(x.image, { fetchImage, sharp });
    const text = [`제목: ${x.title}`, `출처: ${x.source || ''}`, x.summary ? `본문 요약: ${x.summary}` : '', img ? '' : '(사진 없음)', `키워드 분류 결과: ${x.category}`].filter(Boolean).join('\n');
    try {
      const res = await client.beta.messages.parse({
        model: AI_MODEL,
        max_tokens: 2000,
        betas: ['server-side-fallback-2026-07-01'],
        fallbacks: 'default',
        output_config: { effort: 'low', format: outputFormat },
        system,
        messages: [{ role: 'user', content: [...(img ? [img] : []), { type: 'text', text }] }],
      });
      if (res.stop_reason === 'refusal') { x.aiTriedAt = now; return; }
      if (applyAiResult(x, res.parsed_output, lib, now)) changed++;
    } catch (e) {
      const status = e && e.status;
      // 키 문제·사용 한도는 나머지도 똑같이 실패하므로 즉시 중단
      if (status === 401 || status === 403 || status === 429 || status === 402) stop = e;
      errors.push(`${x.title.slice(0, 30)}: ${e && e.name}${status ? ' ' + status : ''}`);
    }
  });
  if (stop) errors.unshift(`AI 분류 중단 · ${stop.name} ${stop.status || ''}`.trim());
  log(`· AI 분류: ${targets.length}건 중 ${changed}건 변경${errors.length ? ` · 오류 ${errors.length}건` : ''}`);
  return { tried: targets.length, changed, errors: stop ? [errors[0]] : errors.length > 3 ? [`AI 분류 오류 ${errors.length}건 (예: ${errors[0]})`] : errors };
}

// 실제 실행용: SDK·zod를 불러와 클라이언트와 출력 형식을 만듦. 키나 패키지가 없으면 null
export async function makeAiFromEnv(env = process.env) {
  if (!env.ANTHROPIC_API_KEY) return null;
  try {
    const { default: Anthropic } = await import('@anthropic-ai/sdk');
    const { betaZodOutputFormat } = await import('@anthropic-ai/sdk/helpers/beta/zod');
    const { z } = await import('zod');
    return {
      client: new Anthropic({ apiKey: env.ANTHROPIC_API_KEY }),
      makeFormat: (categories) => betaZodOutputFormat(z.object({
        category: z.enum(categories),
        confidence: z.enum(['high', 'medium', 'low']),
        reason: z.string(),
      })),
    };
  } catch (e) {
    console.log('· AI 분류 패키지 없음: 키워드 분류만 사용합니다.', e.message);
    return null;
  }
}
