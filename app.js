import { applyOps, buildGroups, uid } from './lib/library.mjs';
let selectedIds = new Set(),
  shownItems = [],
  bulkCategory = '',
  bulkPending = false;
let state,
  view = '전체',
  selectedTags = new Set(),
  current = null;
const $ = (s) => document.querySelector(s);
const esc = (s) =>
  String(s ?? '').replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
  );
const date = (s) =>
  s
    ? new Date(s).toLocaleString('ko-KR', {
        timeZone: 'Asia/Seoul',
        month: 'numeric',
        day: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
      })
    : '아직 수집 전';
// 네이버 블로그 썸네일(type=s3 등 작은 크기)은 큰 크기로 먼저 시도. 실패하면 아래 error 처리에서 원래 주소로 되돌림
function bigImage(u) {
  return /^https:\/\/blogthumb\.pstatic\.net\/.+\?type=s\d+$/.test(u || '') ? u.replace(/\?type=s\d+$/, '?type=w773') : u;
}
document.addEventListener(
  'error',
  (e) => {
    let img = e.target;
    if (!(img instanceof HTMLImageElement) || !img.dataset.orig) return;
    if (img.getAttribute('src') !== img.dataset.orig) img.src = img.dataset.orig;
    else img.style.display = 'none'; // 원본도 없으면 ‘원문에서 확인’ 자리표시가 보임
  },
  true,
);
const REPO = 'javingsu/booth-atlas',
  LS_KEY = 'booth-atlas:pending:v1',
  OPS_MARK = '<!-- booth-atlas:ops -->',
  PUSHED_KEY = 'booth-atlas:pushed:v1';
// 마지막으로 ‘GitHub에 반영’을 눌렀을 때의 마지막 변경 id. 그 뒤로 새 변경이 없으면 닫을 때 경고하지 않음
function lastPushed() {
  try {
    return localStorage.getItem(PUSHED_KEY) || '';
  } catch {
    return '';
  }
}
function unpushed() {
  return pending.length > 0 && pending[pending.length - 1].cid !== lastPushed();
}
window.addEventListener('beforeunload', (e) => {
  if (!unpushed()) return;
  e.preventDefault();
  e.returnValue = '';
});
let base = null,
  pending = [];
function readPending() {
  try {
    let v = JSON.parse(localStorage.getItem(LS_KEY) || '[]');
    pending = Array.isArray(v) ? v : [];
  } catch {
    pending = [];
  }
}
function writePending() {
  try {
    localStorage.setItem(LS_KEY, JSON.stringify(pending));
  } catch {
    toast('이 브라우저에는 변경을 저장할 수 없습니다. ‘변경 내보내기’로 백업해주세요.');
  }
}
function compute() {
  let done = new Set(base.appliedChanges || []),
    n = pending.length;
  pending = pending.filter((o) => o && !done.has(o.cid));
  if (pending.length !== n) writePending();
  let s = applyOps(structuredClone(base), pending, { listingUrls: base.listingUrls || [] }).state;
  s.groups = buildGroups(s.items);
  return s;
}
async function api(path, body) {
  if (path === 'state') {
    if (!base) {
      let r = await fetch('data/library.json', { cache: 'no-cache' });
      if (!r.ok) throw Error('자료 파일 응답 ' + r.status);
      base = await r.json();
      readPending();
    }
    return compute();
  }
  let op = { cid: uid(), at: new Date().toISOString() };
  if (path === 'edit') {
    let { id, ...set } = body;
    Object.assign(op, { op: 'edit', id, set });
  } else if (path === 'bulk')
    Object.assign(op, { op: 'bulk', action: body.action, ids: body.ids, category: body.category });
  else if (path === 'categories' || path === 'tags')
    Object.assign(op, { op: path, action: body.action, name: body.name, newName: body.newName });
  else if (path === 'ingest') Object.assign(op, { op: 'add', item: { ...body.items[0], id: uid() } });
  else throw Error('지원하지 않는 요청입니다.');
  let trial = applyOps(structuredClone(base), [...pending, op], { listingUrls: base.listingUrls || [] }),
    res = trial.results[trial.results.length - 1];
  if (!res || !res.ok)
    throw Error(
      path === 'categories'
        ? '같은 이름이 있거나 바꿀 수 없는 카테고리입니다.'
        : path === 'tags'
          ? '같은 이름의 필터가 있습니다.'
          : '입력값을 확인해주세요.',
    );
  if (path === 'ingest' && res.duplicate) return { added: 0 };
  pending.push(op);
  writePending();
  return path === 'ingest' ? { added: 1 } : { affected: res.affected, ok: true };
}
function renderSync() {
  let bar = $('#syncbar'),
    n = pending.length;
  bar.hidden = !n;
  if (!n) {
    bar.innerHTML = '';
    return;
  }
  let oldest = Math.min(...pending.map((o) => Date.parse(o.at) || Date.now())),
    days = Math.floor((Date.now() - oldest) / 86400000),
    age = days >= 1 ? ' · 가장 오래된 변경 ' + days + '일 전' : '',
    waiting = !unpushed() ? ' · 이슈 등록 후 반영 대기 중' : '';
  bar.classList.toggle('stale', days >= 3 && unpushed());
  bar.innerHTML =
    '<div><strong>이 브라우저에만 저장된 변경 ' +
    n +
    '건' +
    age +
    waiting +
    '</strong>GitHub에 반영하면 모든 기기에서 보이고 다음 자동 수집에도 유지됩니다. 반영 후 1~2분 뒤 새로고침하세요.</div><div class="syncactions"><button id="syncPush" class="solid">GitHub에 반영</button><button id="syncExport">변경 내보내기</button><button id="syncDiscard" class="danger">변경 취소</button></div>';
}
function syncBody() {
  return (
    'BOOTH ATLAS 사이트에서 만든 변경을 저장소에 반영합니다.\n저장소 소유자가 등록하면 자동으로 적용되고 이 이슈는 닫힙니다.\n\n' +
    OPS_MARK +
    '\n```json\n' +
    JSON.stringify({ type: 'booth-atlas-changes', version: 1, ops: pending }) +
    '\n```\n'
  );
}
function syncPush() {
  if (!pending.length) return;
  let title = '[변경 반영] ' + pending.length + '건',
    body = syncBody(),
    head = 'https://github.com/' + REPO + '/issues/new?labels=apply-changes&title=' + encodeURIComponent(title),
    url = head + '&body=' + encodeURIComponent(body);
  if (url.length > 7500) {
    url = head;
    (navigator.clipboard ? navigator.clipboard.writeText(body) : Promise.reject()).then(
      () => toast('변경 내용이 길어 클립보드에 복사했습니다. 열린 이슈 본문에 붙여넣고 등록해주세요.'),
      () => {
        syncExport();
        toast('변경 파일을 내려받았습니다. 열린 이슈에 파일 내용을 붙여넣고 등록해주세요.');
      },
    );
  }
  window.open(url, '_blank', 'noopener');
  try {
    localStorage.setItem(PUSHED_KEY, pending[pending.length - 1].cid);
  } catch {}
  renderSync();
}
function syncExport() {
  let a = document.createElement('a');
  a.href = URL.createObjectURL(
    new Blob([JSON.stringify({ type: 'booth-atlas-changes', version: 1, ops: pending }, null, 2)], {
      type: 'application/json',
    }),
  );
  a.download = 'booth-atlas-changes.json';
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}
async function syncImport(file) {
  let d = JSON.parse(await file.text()),
    ops = Array.isArray(d) ? d : d && Array.isArray(d.ops) ? d.ops : null;
  if (!ops) throw Error('BOOTH ATLAS 변경 파일이 아닙니다.');
  let have = new Set(pending.map((o) => o.cid)),
    add = ops.filter((o) => o && o.op && o.cid && !have.has(o.cid));
  pending.push(...add);
  writePending();
  await load();
  toast(add.length + '건의 변경을 가져왔습니다.');
}
document.addEventListener(
  'click',
  (e) => {
    let id = e.target.closest('button')?.id;
    if (id === 'syncPush') {
      e.stopImmediatePropagation();
      syncPush();
    } else if (id === 'syncExport' || id === 'syncExportAll') {
      e.stopImmediatePropagation();
      syncExport();
    } else if (id === 'syncDiscard') {
      e.stopImmediatePropagation();
      if (
        confirm(
          '이 브라우저에만 저장된 변경 ' +
            pending.length +
            '건을 모두 취소할까요? GitHub에 이미 반영된 내용은 그대로 남습니다.',
        )
      ) {
        pending = [];
        writePending();
        load();
        toast('미반영 변경을 취소했습니다.');
      }
    }
  },
  true,
);
document.addEventListener(
  'change',
  (e) => {
    if (e.target.id === 'syncImport' && e.target.files[0]) {
      e.stopImmediatePropagation();
      syncImport(e.target.files[0])
        .catch((err) => toast(err.message))
        .finally(() => {
          e.target.value = '';
        });
    }
  },
  true,
);
function toast(s) {
  $('#toast').textContent = s;
  $('#toast').style.display = 'block';
  setTimeout(() => ($('#toast').style.display = 'none'), 3500);
}
async function load() {
  try {
    state = await api('state');
    $('#error').style.display = 'none';
    draw();
  } catch (e) {
    $('#error').textContent = '자료를 불러오지 못했습니다. 새로고침하여 다시 시도해주세요. ' + e.message;
    $('#error').style.display = 'block';
  }
}
function draw() {
  let items = state.items.filter((x) => !x.deleted);
  selectedIds = new Set(
    [...selectedIds].filter((id) =>
      state.items.some((x) => x.id === id && (view === '__trash' ? x.deleted : !x.deleted)),
    ),
  );
  $('#total').textContent = state.groups.length;
  $('#lastSync').textContent = '최근 수집 ' + date(state.updatedAt);
  renderSync();
  $('#nav').innerHTML =
    ['전체', '즐겨찾기', ...state.categories, '검토 필요']
      .map(
        (c, i) =>
          '<button class="nav ' +
          (view === c ? 'active' : '') +
          '" data-view="' +
          esc(c) +
          '"><span>' +
          (['▦', '♡'][i] || '↳') +
          ' ' +
          esc(c) +
          '</span><span class="count">' +
          (c === '전체'
            ? state.groups.length
            : c === '즐겨찾기'
              ? items.filter((x) => x.favorite).length
              : c === '검토 필요'
                ? items.filter((x) => x.review).length
                : items.filter((x) => x.category === c).length) +
          '</span></button>',
      )
      .join('') +
    '<button class="nav ' +
    (view === '__trash' ? 'active' : '') +
    '" data-view="__trash"><span>♲ 휴지통</span><span class="count">' +
    state.items.filter((x) => x.deleted).length +
    '</span></button><button class="nav" data-view="settings">＋ 카테고리 관리</button>';
  let old = $('#sourceFilter').value;
  $('#sourceFilter').innerHTML =
    '<option value="">모든 출처</option>' +
    [...new Set((view === '__trash' ? state.items.filter((x) => x.deleted) : items).map((x) => x.source))]
      .sort()
      .map((s) => '<option>' + esc(s) + '</option>')
      .join('');
  $('#sourceFilter').value = old;
  $('#tagrow').innerHTML =
    '<span class="label">참고 용도 · 복수 선택</span>' +
    state.tags
      .map(
        (t) =>
          '<button class="chip ' +
          (selectedTags.has(t) ? 'on' : '') +
          '" data-tag="' +
          esc(t) +
          '">' +
          esc(t) +
          '</button>',
      )
      .join('') +
    '<button class="chip" id="manageTags">＋ 필터 관리</button>';
  render();
}
function render() {
  let tool = ['sources', 'settings'].includes(view);
  $('#library').hidden = tool;
  $('#tools').hidden = !tool;
  $('#heading').textContent =
    view === '전체'
      ? '공간을 만드는 아이디어들.'
      : view === 'sources'
        ? '아이디어가 시작되는 곳.'
        : view === 'settings'
          ? '나만의 기준으로 정리하기.'
          : view === '__trash'
            ? '휴지통'
            : view + ' 레퍼런스';
  if (tool) {
    renderTools();
    return;
  }
  let q = $('#q').value.toLowerCase(),
    source = $('#sourceFilter').value;
  let match = (x) =>
    (view === '전체' ||
      view === '__trash' ||
      (view === '즐겨찾기' ? x.favorite : view === '검토 필요' ? x.review : x.category === view)) &&
    (!source || x.source === source) &&
    [...selectedTags].every((t) => x.tags.includes(t)) &&
    (!q || [x.title, x.note, x.source, x.category, ...x.tags].join(' ').toLowerCase().includes(q));
  let list =
    view === '__trash'
      ? state.items.filter((x) => x.deleted && match(x)).map((x) => ({ ...x, duplicates: [] }))
      : $('#hideDup').checked
        ? state.groups.flatMap((g) => {
            let members = [g, ...g.duplicates.map((id) => state.items.find((x) => x.id === id))],
              chosen = members.find(match);
            return chosen
              ? [{ ...chosen, duplicates: members.filter((x) => x.id !== chosen.id).map((x) => x.id) }]
              : [];
          })
        : state.items.filter((x) => !x.deleted && match(x)).map((x) => ({ ...x, duplicates: [] }));
  shownItems = list;
  let visible = new Set(list.flatMap(cardIds));
  selectedIds = new Set([...selectedIds].filter((id) => visible.has(id)));
  $('#hideDup').disabled = view === '__trash';
  $('#selectAll').checked = list.length > 0 && list.every((x) => cardIds(x).every((id) => selectedIds.has(id)));
  $('#selectAll').indeterminate = selectedIds.size > 0 && !$('#selectAll').checked;
  $('#selectAll').disabled = bulkPending || !list.length;
  renderBulk();
  let sort = $('#sort').value;
  list.sort(
    sort === 'title'
      ? (a, b) => a.title.localeCompare(b.title, 'ko')
      : sort === 'old'
        ? (a, b) => a.createdAt.localeCompare(b.createdAt) || !!b.image - !!a.image
        : (a, b) => b.createdAt.localeCompare(a.createdAt) || !!b.image - !!a.image,
  );
  $('#resultCount').textContent =
    list.length + '개의 레퍼런스' + (selectedTags.size ? ' · 선택한 용도를 모두 포함' : '');
  $('#grid').innerHTML = list.length
    ? list
        .map(
          (x) =>
            '<article class="card ' +
            (cardIds(x).some((id) => selectedIds.has(id)) ? 'selected' : '') +
            '" data-id="' +
            x.id +
            '" tabindex="0" role="button" aria-label="' +
            esc(x.title) +
            ' 상세"><div class="picture"><div class="fallback"><span>▱</span><span>' +
            esc(x.source) +
            ' · 원문에서 확인</span></div>' +
            (x.image
              ? '<img src="' +
                esc(bigImage(x.image)) +
                '" data-orig="' +
                esc(x.image) +
                '" alt="' +
                esc(x.title) +
                '" loading="lazy" referrerpolicy="no-referrer">'
              : '') +
            '<label class="pick"><input type="checkbox" data-pick="' +
            x.id +
            '" aria-label="' +
            esc(x.title) +
            ' 선택" ' +
            (cardIds(x).every((id) => selectedIds.has(id)) ? 'checked' : '') +
            ' ' +
            (bulkPending ? 'disabled' : '') +
            '>선택</label><span class="badge">' +
            esc(x.category) +
            '</span><button class="heart" data-fav="' +
            x.id +
            '" aria-label="즐겨찾기">' +
            (x.favorite ? '♥' : '♡') +
            '</button>' +
            (x.duplicates.length ? '<span class="dupe">유사 이미지 +' + x.duplicates.length + '</span>' : '') +
            '</div><h3>' +
            esc(x.title) +
            '</h3><div class="cardmeta"><span>' +
            esc(x.source) +
            '</span><span class="' +
            (x.review ? 'review' : '') +
            '">' +
            (x.review ? '분류 확인 필요' : x.manual ? '직접 정리함' : '자동 분류') +
            '</span></div><div class="tags">' +
            x.tags.map((t) => '<span class="minitag">' + esc(t) + '</span>').join('') +
            '</div><div class="quickrow"><span>부스 종류</span><select data-quick-cat="' +
            x.id +
            '" ' +
            (view === '__trash' || bulkPending ? 'disabled' : '') +
            ' aria-label="' +
            esc(x.title) +
            ' 부스 종류">' +
            state.categories
              .map((c) => '<option ' + (x.category === c ? 'selected' : '') + '>' + esc(c) + '</option>')
              .join('') +
            '</select><a class="cardlink" href="' +
            esc(x.url) +
            '" target="_blank" rel="noopener noreferrer">원문 ↗</a></div></article>',
        )
        .join('')
    : '<div class="empty">아직 이 조건에 맞는 레퍼런스가 없습니다.<br>필터를 바꾸거나 새 레퍼런스를 추가해보세요.</div>';
}
function cardIds(x) {
  return [x.id, ...(x.duplicates || [])];
}
function renderBulk() {
  let bar = $('#bulkbar');
  bar.hidden = !selectedIds.size;
  if (!selectedIds.size) {
    bar.innerHTML = '';
    return;
  }
  let disabled = bulkPending ? 'disabled' : '';
  bar.innerHTML =
    '<strong>' +
    selectedIds.size +
    '개 선택됨</strong>' +
    (view === '__trash'
      ? '<button id="bulkRestore" class="solid" ' + disabled + '>선택 복구</button>'
      : '<select id="bulkCategory" aria-label="이동할 카테고리" ' +
        disabled +
        '><option value="">이동할 카테고리</option>' +
        state.categories
          .map(
            (c) =>
              '<option value="' + esc(c) + '" ' + (c === bulkCategory ? 'selected' : '') + '>' + esc(c) + '</option>',
          )
          .join('') +
        '</select><button id="bulkMove" class="solid" ' +
        (!bulkCategory || bulkPending ? 'disabled' : '') +
        '>카테고리 이동</button><button id="bulkDelete" class="danger" ' +
        disabled +
        '>선택 삭제</button>') +
    '<button id="clearSelection" ' +
    disabled +
    '>선택 해제</button><span class="hint">' +
    (view === '__trash'
      ? '복구하면 삭제 전 카테고리로 돌아갑니다.'
      : '현재 검색 결과에서 선택한 자료를 처리합니다. 유사 이미지 묶음은 함께 선택되며 개수에 포함됩니다.') +
    '</span>';
}
async function bulk(action) {
  if (bulkPending || !selectedIds.size) return;
  if (action === 'move' && !bulkCategory) return;
  if (
    action === 'delete' &&
    !confirm(selectedIds.size + '개 자료를 휴지통으로 이동할까요? 휴지통에서 복구할 수 있습니다.')
  )
    return;
  bulkPending = true;
  render();
  try {
    let r = await api('bulk', { action, ids: [...selectedIds], category: bulkCategory });
    selectedIds.clear();
    await load();
    toast(
      r.affected +
        '개 자료를 ' +
        (action === 'move' ? '이동했습니다.' : action === 'delete' ? '휴지통으로 이동했습니다.' : '복구했습니다.'),
    );
  } catch (e) {
    toast(e.message);
  } finally {
    bulkPending = false;
    render();
  }
}
function modal(title, body) {
  $('#modalTitle').textContent = title;
  $('#modalBody').innerHTML = body;
  $('#modal').classList.add('open');
  $('#close').focus();
}
function detail(id) {
  let x = state.items.find((x) => x.id === id);
  current = id;
  let g = state.groups.find((x) => x.id === id || x.duplicates.includes(id)),
    dups = g ? [g.id, ...g.duplicates].filter((x) => x !== id) : [];
  modal(
    '레퍼런스 정리',
    '<div class="detail"><div>' +
      (x.image
        ? '<img class="detailphoto" src="' + esc(bigImage(x.image)) + '" data-orig="' + esc(x.image) + '" alt="' + esc(x.title) + '" referrerpolicy="no-referrer">'
        : '<div class="panel">이미지 미리보기가 없는 링크 자료입니다.</div>') +
      '<p><a class="link" target="_blank" rel="noopener noreferrer" href="' +
      esc(x.url) +
      '">' +
      esc(x.source) +
      ' 원문 보기 ↗</a></p><p class="help">수집 ' +
      date(x.createdAt) +
      '<br>자동 분류는 제목·본문 키워드 기준입니다. 수정한 내용은 먼저 이 브라우저에 저장되고, ‘GitHub에 반영’을 누르면 모든 기기와 다음 수집에도 유지됩니다.</p>' +
      (dups.length
        ? '<div class="panel"><b>같이 묶인 이미지 ' +
          dups.length +
          '개</b>' +
          dups
            .map((id) => {
              let y = state.items.find((x) => x.id === id);
              return (
                '<div class="row">' +
                (y.image
                  ? '<img src="' + esc(y.image) + '" style="width:80px;height:60px;object-fit:cover" alt="유사 이미지">'
                  : '') +
                '<a class="link" href="' +
                esc(y.url) +
                '" target="_blank" rel="noopener noreferrer">원문 ↗</a><button data-split="' +
                id +
                '">분리</button></div>'
              );
            })
            .join('') +
          '</div>'
        : '') +
      '</div><div><label class="field" for="editTitle">제목</label><input id="editTitle" class="full" value="' +
      esc(x.title) +
      '"><label class="field" for="editImage">이미지 주소 · 비우면 원문 링크로만 보관</label><input id="editImage" class="full" type="url" placeholder="https:// (이미지를 우클릭 → 이미지 주소 복사)" value="' +
      esc(x.image) +
      '"><label class="field" for="editCat">부스 카테고리</label><select id="editCat">' +
      state.categories
        .map((c) => '<option ' + (x.category === c ? 'selected' : '') + '>' + esc(c) + '</option>')
        .join('') +
      '</select><div class="field">참고 용도 · 여러 개 선택 가능</div>' +
      state.tags
        .map(
          (t) =>
            '<label class="tagcheck"><input type="checkbox" name="editTag" value="' +
            esc(t) +
            '" ' +
            (x.tags.includes(t) ? 'checked' : '') +
            '>' +
            esc(t) +
            '</label>',
        )
        .join('') +
      '<label class="field" for="editNote">이 레퍼런스에서 참고할 점</label><textarea id="editNote" placeholder="예: 타워 높이, 곡선 프레임, 사인 배치…">' +
      esc(x.note) +
      '</textarea><div class="row"><button id="saveEdit" class="solid">저장 · 검토 완료</button><button id="deleteItem">삭제</button></div></div></div>',
  );
}
function add() {
  modal(
    '레퍼런스 직접 추가',
    '<p class="help">Pinterest 핀, Google 결과의 원본 페이지, 네이버 블로그 등 참고한 페이지를 저장하세요.</p><label class="field">제목<input id="newTitle" class="full" placeholder="레퍼런스 이름"></label><label class="field">원문 링크 (https://)<input id="newUrl" class="full" type="url" placeholder="https://"></label><label class="field">이미지 주소 · 선택<input id="newImage" class="full" type="url" placeholder="이미지를 우클릭 → 이미지 주소 복사"></label><label class="field">카테고리</label><select id="newCat">' +
      state.categories.map((c) => '<option>' + esc(c) + '</option>').join('') +
      '</select><p class="help">블로그·핀 링크만으로 이미지가 추출되지 않는 경우 이미지 주소를 함께 입력해주세요. 외부 이미지가 차단되면 원문 링크로 확인할 수 있습니다. 추가한 자료는 먼저 이 브라우저에 저장되며, 상단의 ‘GitHub에 반영’을 누르면 모든 기기에 나타납니다.</p><button class="solid" id="saveNew">추가하기</button>',
  );
}
const searchLinks = [
  [
    'Pinterest',
    'https://www.pinterest.com/search/pins/?q=exhibition%20booth%20design',
    '목공 부스 등 관련 핀의 공개 이미지와 개별 원문 링크를 모읍니다. 이미지 접근이 제한되면 링크로 보관합니다.',
  ],
  [
    'Google 이미지',
    'https://www.google.com/search?tbm=isch&q=exhibition+booth+design',
    '목공·타워·트러스 등 국내외 키워드를 함께 탐색합니다. 검색 결과와 원본 출처를 연결합니다.',
  ],
  [
    '네이버 블로그',
    'https://search.naver.com/search.naver?where=blog&query=%EC%A0%84%EC%8B%9C%EB%B6%80%EC%8A%A4+%EC%8B%9C%EA%B3%B5',
    '공개 RSS에서 시공 사례의 썸네일과 개별 게시글 링크를 수집합니다. 사진이 없으면 링크로 보관합니다.',
  ],
  [
    'Behance',
    'https://www.behance.net/search/projects/exhibition%20booth',
    '해외 부스 디자인·공간 브랜딩 프로젝트 참고.',
  ],
  ['EX Booth', 'https://exhibition-booth.com/category/designexamples/', '공개 시공 포트폴리오를 정기 확인합니다.'],
  ['OCTANORM', 'https://www.octanorm.com/exhibition-systems/', '시스템·기본·모듈 부스의 공식 사례 참고.'],
];
function renderTools() {
  if (view === 'sources') {
    $('#tools').innerHTML =
      '<div class="sourcegrid">' +
      searchLinks
        .map(
          ([n, u, d]) =>
            '<div class="sourcecard"><div class="eyebrow">REFERENCE SOURCE</div><h2>' +
            n +
            '</h2><p>' +
            d +
            '</p><a class="link" target="_blank" rel="noopener noreferrer" href="' +
            u +
            '">검색 · 원문 보기 ↗</a></div>',
        )
        .join('') +
      '</div><div class="panel"><h2>최근 수집 결과</h2>' +
      state.sources
        .map((s) => '<p class="help"><b>' + esc(s.name) + '</b> · ' + esc(s.status) + ' ' + esc(s.count ?? '') + '</p>')
        .join('') +
      '<p class="help">공개 접근 가능 여부는 매 수집 때 확인합니다. <a class="link" href="https://github.com/javingsu/booth-atlas/actions" target="_blank" rel="noopener noreferrer">수집 실행 기록 ↗</a> 차단·로그인 벽은 우회하지 않으며, 모든 사이트의 모든 이미지를 수집하는 방식은 아닙니다.</p></div>';
    return;
  }
  $('#tools').innerHTML =
    '<div class="panel"><h2>카테고리 관리</h2><p class="help">원하는 카테고리를 추가하면 왼쪽 목록과 사진의 분류 선택창에 바로 나타납니다. 이름을 변경하면 기존 자료의 분류도 함께 바뀝니다.</p>' +
    state.categories
      .map(
        (c) =>
          '<div class="row"><span style="min-width:140px">' +
          esc(c) +
          '</span><span class="small">' +
          state.items.filter((x) => !x.deleted && x.category === c).length +
          '개</span>' +
          (c === '미분류'
            ? '<span class="small">기본 분류</span>'
            : '<button data-rename-category="' + esc(c) + '">카테고리 이름 변경</button>') +
          '</div>',
      )
      .join('') +
    '<label class="field" for="newCategory">새 카테고리 이름</label><div class="row"><input id="newCategory" maxlength="40" placeholder="예: 포토존, 팝업스토어, 무대"><button id="addCategory" class="solid">카테고리 추가</button></div></div><div class="panel"><h2>참고 용도 필터</h2><p class="help">부스의 제작 방식과 독립된 태그입니다. 하나의 자료를 타워·형태·이미지 참고에 동시에 넣을 수 있습니다.</p>' +
    state.tags
      .map(
        (t) =>
          '<div class="row"><span style="min-width:140px">' +
          esc(t) +
          '</span><button data-rename="' +
          esc(t) +
          '">이름 변경</button><button data-remove-tag="' +
          esc(t) +
          '">삭제</button></div>',
      )
      .join('') +
    '<div class="row"><input id="newTag" placeholder="새 필터 이름"><button id="addTag" class="solid">필터 추가</button></div></div><div class="panel"><h2>중복 이미지 처리</h2><p class="help">동일 원문 주소·이미지 주소·파일 SHA-256과 256비트 지각 해시(dHash)를 비교합니다. 지각 해시 99% 이상(차이 2비트 이하), 평균색 차이 5 이하인 자료를 대표 1장으로 묶습니다. 이 수치는 알고리즘 기준 근사값입니다. 큰 크롭·다른 시점의 사진까지 같은 것으로 처리하지는 않습니다.<br>해시를 얻지 못한 이미지는 이미지 주소가 같을 때만 묶습니다. 카드의 ‘유사 이미지’에서 묶음을 확인하거나 분리할 수 있습니다. 목록의 체크를 해제하면 전체를 볼 수 있습니다.</p></div><div class="panel"><h2>주간 수집 이력</h2><p class="help">매주 월요일 오전 9시(한국 시간) GitHub Actions에서 자동 수집합니다. 저장소에 반영된 분류·메모·태그는 다음 수집에도 보존됩니다. <a class="link" href="https://github.com/javingsu/booth-atlas/actions/workflows/update.yml" target="_blank" rel="noopener noreferrer">지금 수집 실행 ↗</a></p>' +
    state.runs
      .slice(0, 10)
      .map(
        (r) =>
          '<p class="help">' +
          date(r.at) +
          ' · 신규 ' +
          r.added +
          '개 · 누적 ' +
          r.total +
          '개' +
          (r.note ? '<br>' + esc(r.note) : '') +
          ((r.errors || []).length ? '<br>' + r.errors.map(esc).join('<br>') : '') +
          '</p>',
      )
      .join('') +
    '<div class="row"><button id="export">자료 백업(JSON)</button><button id="syncExportAll">미반영 변경 내보내기</button><label class="small" style="display:inline-flex;align-items:center;gap:6px;cursor:pointer"><input type="file" id="syncImport" accept="application/json,.json" style="max-width:210px"> 변경 가져오기</label></div></div>';
}
document.addEventListener('click', async (e) => {
  try {
    if (e.target.closest('[data-quick-cat],.pick,a')) return;
    let b = e.target.closest('button'),
      card = e.target.closest('.card');
    if (b?.dataset.view) {
      selectedIds.clear();
      view = b.dataset.view;
      selectedTags.clear();
      draw();
      return;
    }
    if (b?.dataset.tag) {
      selectedIds.clear();
      let t = b.dataset.tag;
      selectedTags.has(t) ? selectedTags.delete(t) : selectedTags.add(t);
      draw();
      return;
    }
    if (b?.dataset.fav) {
      let x = state.items.find((x) => x.id === b.dataset.fav);
      await api('edit', { id: x.id, favorite: !x.favorite });
      await load();
      return;
    }
    if (b?.dataset.split) {
      let id = b.dataset.split;
      await api('edit', { id, separateFrom: [current] });
      await load();
      detail(current);
      toast('별도 이미지로 분리했습니다.');
      return;
    }
    if (b?.dataset.renameCategory) {
      let old = b.dataset.renameCategory,
        n = prompt('새 카테고리 이름', old);
      if (n?.trim() && n.trim() !== old) {
        await api('categories', { action: 'rename', name: old, newName: n });
        await load();
        toast('카테고리 이름과 기존 자료의 분류를 변경했습니다.');
      }
      return;
    }
    if (b?.dataset.rename) {
      let n = prompt('새 필터 이름', b.dataset.rename);
      if (n?.trim()) {
        await api('tags', { action: 'rename', name: b.dataset.rename, newName: n });
        await load();
      }
      return;
    }
    if (b?.dataset.removeTag) {
      if (confirm('필터를 삭제할까요? 자료는 유지됩니다.')) {
        await api('tags', { action: 'delete', name: b.dataset.removeTag });
        await load();
      }
      return;
    }
    if (card) {
      detail(card.dataset.id);
      return;
    }
    let id = b?.id;
    if (id === 'clearSelection') {
      selectedIds.clear();
      render();
      return;
    }
    if (id === 'bulkMove') {
      await bulk('move');
      return;
    }
    if (id === 'bulkDelete') {
      await bulk('delete');
      return;
    }
    if (id === 'bulkRestore') {
      await bulk('restore');
      return;
    }
    if (id === 'addBtn') add();
    if (id === 'close') $('#modal').classList.remove('open');
    if (id === 'manageTags') {
      view = 'settings';
      draw();
    }
    if (id === 'saveEdit') {
      let img = $('#editImage').value.trim();
      if (img && !/^https:\/\//.test(img)) throw Error('이미지 주소는 https://로 시작해야 합니다.');
      await api('edit', {
        id: current,
        title: $('#editTitle').value,
        image: img,
        category: $('#editCat').value,
        tags: [...document.querySelectorAll('[name=editTag]:checked')].map((x) => x.value),
        note: $('#editNote').value,
      });
      $('#modal').classList.remove('open');
      await load();
      toast('분류와 참고 용도를 저장했습니다.');
    }
    if (id === 'deleteItem' && confirm('이 자료를 목록에서 삭제할까요? 재수집 시에도 다시 표시되지 않습니다.')) {
      await api('edit', { id: current, deleted: true });
      $('#modal').classList.remove('open');
      await load();
    }
    if (id === 'saveNew') {
      let url = $('#newUrl').value.trim(),
        title = $('#newTitle').value.trim(),
        image = $('#newImage').value.trim();
      if (!title || !url.startsWith('https://') || (image && !image.startsWith('https://')))
        throw Error('제목과 올바른 https 링크를 입력해주세요.');
      let r = await api('ingest', {
        items: [{ title, url, image, category: $('#newCat').value, source: new URL(url).hostname }],
      });
      $('#modal').classList.remove('open');
      await load();
      toast(r.added ? '레퍼런스를 추가했습니다.' : '이미 저장된 자료입니다.');
    }
    if (id === 'addCategory') {
      let name = $('#newCategory').value.trim();
      if (!name) throw Error('추가할 카테고리 이름을 입력해주세요.');
      b.disabled = true;
      try {
        await api('categories', { action: 'add', name });
        await load();
        toast('카테고리를 추가했습니다.');
      } finally {
        b.disabled = false;
      }
    }
    if (id === 'addTag') {
      let name = $('#newTag').value.trim();
      if (name) {
        await api('tags', { action: 'add', name });
        await load();
      }
    }
    if (id === 'export') {
      let a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([JSON.stringify(state, null, 2)], { type: 'application/json' }));
      a.download = 'booth-atlas-backup.json';
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 5000);
    }
  } catch (e) {
    toast(e.message);
  }
});
document.addEventListener('change', async (e) => {
  if (e.target.id === 'selectAll') {
    if (bulkPending) return;
    selectedIds = e.target.checked ? new Set(shownItems.flatMap(cardIds)) : new Set();
    render();
    return;
  }
  if (e.target.dataset.pick) {
    if (bulkPending) return;
    let x = shownItems.find((x) => x.id === e.target.dataset.pick);
    if (x) {
      for (let id of cardIds(x)) e.target.checked ? selectedIds.add(id) : selectedIds.delete(id);
      render();
    }
    return;
  }
  if (e.target.id === 'bulkCategory') {
    bulkCategory = e.target.value;
    renderBulk();
    return;
  }
  let select = e.target.closest('[data-quick-cat]');
  if (!select) return;
  let id = select.dataset.quickCat,
    previous = state.items.find((x) => x.id === id)?.category;
  select.disabled = true;
  try {
    await api('edit', { id, category: select.value });
    await load();
    toast('부스 종류를 ' + select.value + '로 저장했습니다.');
  } catch (err) {
    select.value = previous;
    toast(err.message);
  } finally {
    select.disabled = false;
  }
});
['q', 'sourceFilter', 'sort', 'hideDup'].forEach((id) =>
  $('#' + id).addEventListener(id === 'q' ? 'input' : 'change', () => {
    if (state) {
      selectedIds.clear();
      render();
    }
  }),
);
$('#modal').addEventListener('click', (e) => {
  if (e.target === $('#modal')) $('#modal').classList.remove('open');
});
document.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && e.target.id === 'newCategory') {
    e.preventDefault();
    $('#addCategory').click();
    return;
  }
  if (e.key === 'Escape') $('#modal').classList.remove('open');
  if (e.key === 'Enter' && e.target.matches('.card')) detail(e.target.dataset.id);
});
load();
