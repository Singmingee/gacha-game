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
 *                  예) 'assets/cards/sssp_01.jpg'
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
    'S':    { grade: 'S',    color: '#ff5f6d', color2: '#8f1f2c', glow: 'rgba(255,95,109,.6)',   holo: true,  label: '초월' },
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
    gemPerTicket: 160,     // 보석 160개 = 티켓 1장 (1,600개 = 10장)
    startTickets: 0,       // 신규 가입 초기 티켓 0장
    startGems: 3200,       // 신규 가입 초기 보석 3,200개
    cardArtDir: 'assets/cards/',
    // true 로 두면 assets/cards/<id>.(webp|png|jpg|jpeg) 파일을 자동 탐색합니다.
    // 기본값 false: 파일이 없을 때 404 요청을 만들지 않고 SVG 플레이스홀더를 씁니다.
    autoDetectArt: false,
    cardArtExts: ['webp', 'png', 'jpg', 'jpeg']
  };

  /* ── 픽업 배너 ───────────────────────────────────────────────────────── */
  global.BANNER = {
    id: 'banner-wizard',
    name: '한정 픽업 · 천재 마법사',
    title: '안경 쓴 천재 마법사',
    subtitle: '황태자가 되기 싫습니다 — SSS+ PICK UP',
    featuredId: 'sssp_01',
    period: '상시 진행 중 · 실제 결제 없음(시뮬레이션)',
    note: 'SSS+ 등장 시 50% 확률로 픽업. 픽뚫 시 다음 SSS+는 확천.'
  };

  /* ── 카드 풀 (19장) ──────────────────────────────────────────────────────
   *  실제 사진 카드 15장이 주인공:
   *    E·D·C 각 2장 · A 5장 · S 1장 · SSS 1장 · SSS+ 2장(픽업 1 + 상시 1)
   *  B · SS 는 사진이 아직 없는 자리(플레이스홀더) 카드 2장씩.
   * -------------------------------------------------------------------- */
  global.CARD_POOL = [
    /* SSS+ · 2장 (픽업 1 + 상시 1) */
    { id: 'sssp_01', name: '안경 쓴 천재 마법사', title: '황태자가 되기 싫습니다', grade: 'SSS+', featured: true,  img: 'assets/cards/sssp_01.jpg' },
    { id: 'sssp_02', name: '북부대공의 반려용',   title: '되기로 했습니다',         grade: 'SSS+', featured: false, img: 'assets/cards/sssp_02.jpg' },

    /* SSS · 1장 */
    { id: 'sss_01',  name: '황태자 전하',         title: '왜 거기서 그러고 계십니까?', grade: 'SSS', featured: false, img: 'assets/cards/sss_01.jpg' },

    /* SS · 2장 (사진 대기) */
    { id: 'ss_01',   name: '시엘',                title: '창공의 사수',            grade: 'SS', featured: false, img: null },
    { id: 'ss_02',   name: '라피스',              title: '청염의 검객',            grade: 'SS', featured: false, img: null },

    /* S · 1장 */
    { id: 's_01',    name: '쓰레기라도 괜찮아 · 스페셜', title: '스페셜 에디션으로 다시 태어나다', grade: 'S', featured: false, img: 'assets/cards/s_01.jpg' },

    /* A · 5장 */
    { id: 'a_01',    name: '신데렐라 피규어',     title: '유리 구두는 내 차지',      grade: 'A', featured: false, img: 'assets/cards/a_01.jpg', fit: 'contain' },
    { id: 'a_02',    name: '쓰레기라도 괜찮아',   title: '그래도 너는 괜찮아',      grade: 'A', featured: false, img: 'assets/cards/a_02.jpg' },
    { id: 'a_03',    name: '교실의 따봉',         title: '오늘도 최고로 인정!',      grade: 'A', featured: false, img: 'assets/cards/a_03.jpg', fit: 'contain' },
    { id: 'a_04',    name: '화남의 턱',           title: '각도가 곧 분노다',        grade: 'A', featured: false, img: 'assets/cards/a_04.jpg', fit: 'contain' },
    { id: 'a_05',    name: '만화경 헤드셋',       title: '세상이 예술로 보이는 이유', grade: 'A', featured: false, img: 'assets/cards/a_05.jpg', fit: 'contain' },

    /* B · 2장 (사진 대기) */
    { id: 'b_01',    name: '도윤',                title: '신참 기사',              grade: 'B', featured: false, img: null },
    { id: 'b_02',    name: '세라',                title: '마을의 성직자',          grade: 'B', featured: false, img: null },

    /* C · 2장 */
    { id: 'c_01',    name: '안경 왜곡 렌즈',      title: '세상이 두 배로 웃겨 보여', grade: 'C', featured: false, img: 'assets/cards/c_01.jpg', fit: 'contain' },
    { id: 'c_02',    name: '거울 대칭 모은 눈',   title: '왼쪽도 오른쪽도 나',      grade: 'C', featured: false, img: 'assets/cards/c_02.jpg', fit: 'contain' },

    /* D · 2장 */
    { id: 'd_01',    name: '안경 활짝 미소',      title: '오늘의 행복 게이지 풀충전', grade: 'D', featured: false, img: 'assets/cards/d_01.jpg' },
    { id: 'd_02',    name: '드럼스틱 인중 밸런서', title: '인중 위 1g의 집중력',      grade: 'D', featured: false, img: 'assets/cards/d_02.jpg', fit: 'contain' },

    /* E · 2장 */
    { id: 'e_01',    name: '책상 수면 마스터',    title: '꿈속에서도 숙제 중',      grade: 'E', featured: false, img: 'assets/cards/e_01.jpg', fit: 'contain' },
    { id: 'e_02',    name: '외계인 대두',         title: '지구 정복은 내일부터',    grade: 'E', featured: false, img: 'assets/cards/e_02.jpg', fit: 'contain' }
  ];
})(typeof window !== 'undefined' ? window : globalThis);
