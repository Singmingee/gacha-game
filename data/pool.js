/* =============================================================================
 *  data/pool.js  ·  카드 풀 / 등급 / 확률 / 배너 설정 (데이터만 모아둔 파일)
 * -----------------------------------------------------------------------------
 *  사진(일러스트)을 나중에 넣을 때 손대는 곳은 여기와 assets/cards/ 폴더뿐입니다.
 *
 *  1) 카드 추가/이름 변경  →  CARD_POOL 배열에 항목 추가
 *     { id, name, title, grade, featured, img }
 *       id       : 고유 ID. 이미지 파일 이름과 맞추면 자동으로 연결됩니다.
 *                  (assets/cards/<id>.webp | .png | .jpg | .jpeg)
 *       name     : 캐릭터 이름
 *       title    : 한 줄 수식어(카드 하단에 표시)
 *       grade    : 'E' | 'D' | 'C' | 'B' | 'A' | 'S' | 'SS' | 'SSS' | 'SSS+'
 *       featured : true = 픽업(한정) / false = 상시(픽뚫)  ※ SSS+ 에서 50:50 판정에 사용
 *       img      : null 이면 id 기반 자동 탐색. 직접 경로를 넣어도 됩니다.
 *                  예) 'assets/cards/sssp_01.png'
 *
 *  2) 확률 조정  →  RATES 배열 (합계 100)
 *  3) 천장/비용  →  GAME_CONFIG
 * ========================================================================== */
(function (global) {
  'use strict';

  /* ── 등급 메타 (색상 · 글로우 · 홀로그램) ─────────────────────────────── */
  global.GRADE_META = {
    'E':    { grade: 'E',    color: '#8a94a6', color2: '#4d5668', glow: 'rgba(138,148,166,.45)', holo: false, label: '이물' },
    'D':    { grade: 'D',    color: '#4fd1c5', color2: '#1f7a72', glow: 'rgba(79,209,197,.45)',  holo: false, label: '하급' },
    'C':    { grade: 'C',    color: '#4b9cff', color2: '#2350b8', glow: 'rgba(75,156,255,.5)',   holo: false, label: '중급' },
    'B':    { grade: 'B',    color: '#7b6cff', color2: '#3f2fa8', glow: 'rgba(123,108,255,.5)',  holo: false, label: '상급' },
    'A':    { grade: 'A',    color: '#c061ff', color2: '#6d21b0', glow: 'rgba(192,97,255,.55)',  holo: false, label: '특급' },
    'S':    { grade: 'S',    color: '#ff77c8', color2: '#b02a7c', glow: 'rgba(255,119,200,.6)',  holo: true,  label: '초월' },
    'SS':   { grade: 'SS',   color: '#ffa93d', color2: '#b5600a', glow: 'rgba(255,169,61,.65)',  holo: true,  label: '각성' },
    'SSS':  { grade: 'SSS',  color: '#ffe37a', color2: '#c79a17', glow: 'rgba(255,227,122,.75)', holo: true,  label: '전설' },
    'SSS+': { grade: 'SSS+', color: '#ff6fb5', color2: '#ffd166', glow: 'rgba(255,143,199,.9)',  holo: true,  label: '신화' }
  };

  /* 등급 순서 (낮은 → 높은) */
  global.GRADE_ORDER = ['E', 'D', 'C', 'B', 'A', 'S', 'SS', 'SSS', 'SSS+'];

  /* ── 등급별 기본 확률 (%) — 합계 100 ─────────────────────────────────── */
  global.RATES = [
    { grade: 'SSS+', rate: 0.3, desc: '최고 등급 · 픽업/픽뚫 50:50 대상' },
    { grade: 'SSS',  rate: 1.0, desc: '전설' },
    { grade: 'SS',   rate: 3.2, desc: '각성' },
    { grade: 'S',    rate: 6.5, desc: '초월' },
    { grade: 'A',    rate: 15.0, desc: '특급' },
    { grade: 'B',    rate: 22.0, desc: '상급' },
    { grade: 'C',    rate: 26.0, desc: '중급' },
    { grade: 'D',    rate: 18.0, desc: '하급' },
    { grade: 'E',    rate: 8.0, desc: '이물' }
  ];

  /* ── 게임 규칙 · 재화 설정 ───────────────────────────────────────────── */
  global.GAME_CONFIG = {
    hardPity: 80,          // 80뽑 천장(반천장) : 80회째 SSS+ 확정
    softPityStart: 72,     // 73회째부터 SSS+ 확률 상승 시작 (소프트 천장)
    softPityStep: 4.0,     // 소프트 천장 1뽑당 상승폭 (%p)
    fiftyFifty: 0.5,       // SSS+ 등장 시 픽업 확률 (나머지는 픽뚫 → 확천)
    guaranteePulls: 160,   // 픽뚫 1회 이후 최대 160뽑 안에 픽업 확정
    costSingle: 1,         // 1회 뽑기 티켓
    costTen: 10,           // 10회 뽑기 티켓
    freeChargeTickets: 20, // 무료 충전 1회당 티켓
    freeChargeGems: 1600,  // 무료 충전 1회당 보석
    gemPerTicket: 160,     // 보석 → 티켓 교환 단가
    startTickets: 160,
    startGems: 3200,
    cardArtDir: 'assets/cards/',
    // true 로 두면 assets/cards/<id>.(webp|png|jpg|jpeg) 파일을 자동 탐색합니다.
    // 기본값 false: 파일이 없을 때 404 요청을 만들지 않고 SVG 플레이스홀더를 씁니다.
    autoDetectArt: false,
    cardArtExts: ['webp', 'png', 'jpg', 'jpeg']
  };

  /* ── 픽업 배너 ───────────────────────────────────────────────────────── */
  global.BANNER = {
    id: 'banner-lumina',
    name: '한정 픽업 · 성운의 계승자',
    title: '루미나',
    subtitle: 'Stellar Inheritance — LU M I N A',
    featuredId: 'sssp_01',
    period: '상시 진행 중 · 실제 결제 없음(시뮬레이션)',
    note: 'SSS+ 등장 시 50% 확률로 픽업 캐릭터. 픽뚫 시 다음 SSS+는 확천.'
  };

  /* ── 카드 풀 (45장) ──────────────────────────────────────────────────── */
  global.CARD_POOL = [
    /* SSS+ · 4장 (픽업 1 + 상시 3) */
    { id: 'sssp_01', name: '루미나',   title: '성운의 계승자',     grade: 'SSS+', featured: true,  img: null },
    { id: 'sssp_02', name: '아르카나', title: '무한의 서약',       grade: 'SSS+', featured: false, img: null },
    { id: 'sssp_03', name: '이클립스', title: '월식의 지배자',     grade: 'SSS+', featured: false, img: null },
    { id: 'sssp_04', name: '세라프',   title: '백야의 수호자',     grade: 'SSS+', featured: false, img: null },

    /* SSS · 5장 */
    { id: 'sss_01',  name: '리제',     title: '잿빛 서약',         grade: 'SSS', featured: false, img: null },
    { id: 'sss_02',  name: '아스텔',   title: '성좌의 항해자',     grade: 'SSS', featured: false, img: null },
    { id: 'sss_03',  name: '카르마',   title: '업화의 집행자',     grade: 'SSS', featured: false, img: null },
    { id: 'sss_04',  name: '유니스',   title: '빙결의 아리아',     grade: 'SSS', featured: false, img: null },
    { id: 'sss_05',  name: '베르제',   title: '심연의 기록관',     grade: 'SSS', featured: false, img: null },

    /* SS · 6장 */
    { id: 'ss_01',   name: '시엘',     title: '창공의 사수',       grade: 'SS', featured: false, img: null },
    { id: 'ss_02',   name: '라피스',   title: '청염의 검객',       grade: 'SS', featured: false, img: null },
    { id: 'ss_03',   name: '오르카',   title: '파도소환사',        grade: 'SS', featured: false, img: null },
    { id: 'ss_04',   name: '미라주',   title: '환영의 무희',       grade: 'SS', featured: false, img: null },
    { id: 'ss_05',   name: '테오',     title: '성화의 기사',       grade: 'SS', featured: false, img: null },
    { id: 'ss_06',   name: '린제',     title: '황혼의 추적자',     grade: 'SS', featured: false, img: null },

    /* S · 6장 */
    { id: 's_01',    name: '하루',     title: '벚꽃 검무',         grade: 'S', featured: false, img: null },
    { id: 's_02',    name: '세인',     title: '은빛 방패',         grade: 'S', featured: false, img: null },
    { id: 's_03',    name: '카이',     title: '질풍의 창',         grade: 'S', featured: false, img: null },
    { id: 's_04',    name: '유리',     title: '성광의 성가',       grade: 'S', featured: false, img: null },
    { id: 's_05',    name: '노아',     title: '심해의 인도자',     grade: 'S', featured: false, img: null },
    { id: 's_06',    name: '이브',     title: '금기의 마도서',     grade: 'S', featured: false, img: null },

    /* A · 6장 */
    { id: 'a_01',    name: '켄',       title: '불꽃 주먹',         grade: 'A', featured: false, img: null },
    { id: 'a_02',    name: '루카',     title: '전격 공학자',       grade: 'A', featured: false, img: null },
    { id: 'a_03',    name: '미오',     title: '달빛 궁수',         grade: 'A', featured: false, img: null },
    { id: 'a_04',    name: '소라',     title: '바람의 노래',       grade: 'A', featured: false, img: null },
    { id: 'a_05',    name: '진',       title: '강철의 방벽',       grade: 'A', featured: false, img: null },
    { id: 'a_06',    name: '아린',     title: '정원의 마법사',     grade: 'A', featured: false, img: null },

    /* B · 5장 */
    { id: 'b_01',    name: '도윤',     title: '신참 기사',         grade: 'B', featured: false, img: null },
    { id: 'b_02',    name: '세라',     title: '마을의 성직자',     grade: 'B', featured: false, img: null },
    { id: 'b_03',    name: '한별',     title: '별지기 견습',       grade: 'B', featured: false, img: null },
    { id: 'b_04',    name: '레오',     title: '용병 궁수',         grade: 'B', featured: false, img: null },
    { id: 'b_05',    name: '미카',     title: '정찰병',            grade: 'B', featured: false, img: null },

    /* C · 5장 */
    { id: 'c_01',    name: '준',       title: '훈련병',            grade: 'C', featured: false, img: null },
    { id: 'c_02',    name: '나래',     title: '삐걱이는 정비공',   grade: 'C', featured: false, img: null },
    { id: 'c_03',    name: '시온',     title: '방랑 치료사',       grade: 'C', featured: false, img: null },
    { id: 'c_04',    name: '알렌',     title: '하급 마법사',       grade: 'C', featured: false, img: null },
    { id: 'c_05',    name: '에코',     title: '정보상',            grade: 'C', featured: false, img: null },

    /* D · 4장 */
    { id: 'd_01',    name: '보라',     title: '약초 채집꾼',       grade: 'D', featured: false, img: null },
    { id: 'd_02',    name: '태오',     title: '순찰병',            grade: 'D', featured: false, img: null },
    { id: 'd_03',    name: '리사',     title: '상단 점원',         grade: 'D', featured: false, img: null },
    { id: 'd_04',    name: '규',       title: '낚시꾼',            grade: 'D', featured: false, img: null },

    /* E · 4장 */
    { id: 'e_01',    name: '민',       title: '견습 잡역부',       grade: 'E', featured: false, img: null },
    { id: 'e_02',    name: '소이',     title: '빵집 아르바이트',   grade: 'E', featured: false, img: null },
    { id: 'e_03',    name: '찬',       title: '문지기',            grade: 'E', featured: false, img: null },
    { id: 'e_04',    name: '유키',     title: '행상인',            grade: 'E', featured: false, img: null }
  ];
})(typeof window !== 'undefined' ? window : globalThis);
