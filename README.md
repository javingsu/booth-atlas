# BOOTH ATLAS

전시 부스 디자인·시공 레퍼런스 라이브러리입니다. ChatGPT Sites 버전(booth-atlas-studio)에서 GitHub Pages로 옮겼습니다.

- 사이트: https://javingsu.github.io/booth-atlas/ (검색엔진 노출 차단 `noindex`)
- 자료: `data/library.json` — 원본 사이트의 레퍼런스 259건(대표 255건)과 분류·출처·수집 이력을 그대로 옮겼습니다.

## 자동 업데이트

`.github/workflows/update.yml`

| 언제 | 하는 일 |
|:--|:--|
| 매주 월요일 09:07 (한국 시간) | 공개 출처에서 새 레퍼런스 수집 → 분류·중복 정리 → 저장 → 배포 |
| Actions 탭 › Run workflow | 위 수집을 지금 바로 실행 |
| 소유자가 이슈 등록 | 사이트의 ‘GitHub에 반영’ 변경 / ‘레퍼런스 추가’ 이슈 폼을 반영하고 이슈를 닫음 |
| `index.html`·`lib/`·`data/` 수정 push | 사이트만 다시 배포 |

수집 출처(`collector/config.json`, 17곳): 네이버 블로그 공개 RSS 6곳(bmsplan, groupmco88, epicdesigngroup_01, lf-exhibition, dimca, seouladcom88), 부스 시공 블로그(Tistory RSS), 국내 업체 포트폴리오(전시기획틈, 프로디자인그룹, 뚝딱제작소, 디온웍스, FM BUILD), 해외(EX Booth, Blue Point, Uniplan, Booth Exhibits), 디자인 매체(Dezeen 전시 디자인 — 박람회 부스·전시 공간 기사만).
수집 방식은 RSS, 포트폴리오 목록 HTML(카드·이미지), WordPress REST API 세 가지입니다.
Pinterest·Behance·빌드만 등 로그인·차단이 있는 곳은 우회하지 않고 직접 추가한 링크만 보관합니다.

- **분류**: 1차로 제목·본문 요약의 키워드(목공/블럭/옥타·패브릭/트러스/컨퍼런스, 일본어 포함). 한 종류만 뚜렷하면 ‘자동 분류’, 애매하면 ‘분류 확인 필요’. 직접 정리한 자료(`manual`)는 수집기가 바꾸지 않습니다.
- **AI 분류(선택)**: 저장소 Settings › Secrets and variables › Actions 에 `ANTHROPIC_API_KEY`를 등록하면, 매주 새 자료와 ‘검토 필요’ 자료 최대 60건(`config.json`의 `aiPerRun`)을 대표 사진·제목으로 다시 분류합니다(Claude Opus 5.5). 확신이 높으면 확정, 중간이면 카테고리만 바꾸고 검토 표시 유지, 낮으면 그대로 둡니다. 한 번 본 자료는 30일 동안 다시 보내지 않습니다. 키가 없으면 이 단계는 건너뜁니다.
- **수집 실패 알림**: 출처 접속이 실패하면(일시적 오류는 2번 재시도) `collect-failure` 라벨 이슈를 열고, 다음 수집이 정상이면 자동으로 닫습니다.
- **끊긴 이미지**: 원본 이미지가 404/410이면 비우고 다음 수집 때 원문 대표 이미지를 다시 찾습니다. 사이트는 네이버 작은 썸네일을 큰 크기로 먼저 불러오고, 안 되면 원래 크기로 되돌립니다.
- **중복**: 원문 주소 · 이미지 주소 · 이미지 SHA-256 · 256비트 dHash(차이 2비트 이하, 평균색 차이 5 이하).
- **이미지 없는 자료**: 원문 페이지의 대표 이미지(og:image)를 30일 간격으로 다시 찾아봅니다.

## 사이트에서 편집하기

즐겨찾기·분류·메모·태그·삭제·레퍼런스 추가는 먼저 그 브라우저에 저장되고(상단 노란 막대), **GitHub에 반영**을 누르면 변경 내용이 담긴 이슈가 열립니다. 등록하면 워크플로가 `data/library.json`에 적용하고 1~2분 뒤 모든 기기에 보입니다. 이슈는 저장소 소유자가 연 것만 처리합니다.

## 개발

```bash
node test/run_test.mjs   # 가짜 fetch 통합 테스트 (네트워크 불필요)
node test/ui_smoke.mjs   # 화면 스모크 테스트 (Playwright가 있을 때만, 없으면 건너뜀)
```

- `index.html` · `app.css` · `app.js` — 사이트 (빌드 없이 그대로 배포)
- `lib/library.mjs` — 사이트와 수집기가 함께 쓰는 순수 함수(분류, 중복, 변경 적용)
- `collector/classify-ai.mjs` — AI 분류 (키가 있을 때만)
- `collector/parsers.mjs` — RSS·HTML 파서, `collector/collect.mjs` — 주간 수집, `collector/apply-issue.mjs` — 이슈 반영

이미지의 저작권은 각 원저작자에게 있습니다. 이미지는 저장소에 복사하지 않고 원래 주소에서 불러오며, 게시 중단 요청은 이슈로 받습니다.
