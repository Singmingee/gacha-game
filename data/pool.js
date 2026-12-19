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
 *       mediaType: 'video' 를 넣으면 img 경로의 mp4/webm 을 카드에서
 *                  <video autoplay loop muted playsinline> 로 재생합니다.
 *                  예) { id:'sssp_vid_01', grade:'SSS+', mediaType:'video',
 *                        img:'assets/cards/sssp_vid_01.mp4' }
 *       fit      : 'contain' 이면 카드 영역 안에 원본 비율 그대로(레터박스),
 *                  없으면 카드 영역을 꽉 채웁니다(cover · 동영상 기본값).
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

  /* 등급 순서 (낮은 → 높은) — 내부 ID는 기존 그대로 유지(DB/저장 데이터 호환) */
  global.GRADE_ORDER = ['E', 'D', 'C', 'B', 'A', 'S', 'SS', 'SSS', 'SSS+'];

  /* ── v196 · 9단계 등급 표시 라벨 (내부 ID → 화면 표시) ──────────────────
   *  · 내부 데이터 키('E'~'SSS+')는 Firebase 유저 보유 카드 · cardOverrides ·
   *    pickupCardIds 호환을 위해 절대 바꾸지 않고, 화면에 보이는 라벨만 매핑합니다.
   *  · E→N · D→R · C→HR · B→SR · A→SSR · S→UR · SS→MYTH · SSS→CELESTIA · SSS+→ASTRA
   *  · ★1~★5 는 그대로 표시합니다. */
  global.GRADE_LABEL = {
    'E': 'N', 'D': 'R', 'C': 'HR', 'B': 'SR', 'A': 'SSR',
    'S': 'UR', 'SS': 'MYTH', 'SSS': 'CELESTIA', 'SSS+': 'ASTRA',
    '★1': '★1', '★2': '★2', '★3': '★3', '★4': '★4', '★5': '★5'
  };
  global.gradeLabel = function (g) {
    var k = (g == null) ? '' : String(g);
    return global.GRADE_LABEL[k] || k;
  };

  /* ── 등급별 기본 확률 (%) — 합계 100 ─────────────────────────────────── */
  global.RATES = [
    { grade: 'SSS+', rate: 0.01, desc: '최고 등급 · 픽업/픽뚫 50:50 대상 (광활한 극악 — 10연차 약 0.1%)' },
    { grade: 'SSS',  rate: 0.4,  desc: '전설' },
    { grade: 'SS',   rate: 0.9,  desc: '각성' },
    { grade: 'S',    rate: 2.0,  desc: '초월' },
    { grade: 'A',    rate: 10.4, desc: '특급' },
    { grade: 'B',    rate: 0.0,  desc: '상급 · 카드 0장(현재 0% — 비활성)' },
    { grade: 'C',    rate: 24.0, desc: '중급' },
    { grade: 'D',    rate: 30.0, desc: '하급' },
    { grade: 'E',    rate: 32.29, desc: '이물' }
  ];
  /* ── 게임 규칙 · 재화 설정 ───────────────────────────────────────────── */
  global.GAME_CONFIG = {
    hardPity: 90,         // 🎯 90뽑 확정 천장 : 90회째 SSS+ 무조건 확정 (74뽑 6%부터 1뽑당 +6%p 로 90뽑 100%)
    /* 🌟 Special Warp · Special Equipment — 별 등급(★1~★5) 전용 규칙 (js/special.js 가 사용)
     *  · 1~179뽑 ★5 0.005% · 180뽑째부터 1뽑마다 +4.76%p → 200뽑 100% 확정 · ★5 50% 픽업/픽뚫
     *  · 전용 티켓(스페셜 티켓)만 사용 — 일반/장비 티켓과 절대 섞이지 않습니다 */
    startSpecTickets: 0,   // 🌟 스페셜 티켓 지급량 (신규 계정)
    gemPerSpecTicket: 800, // 은하옥 800개 = 스페셜 티켓 1장 (훨씬 귀하게)
    freeChargeSpecTickets: 20, // 무료 충전 1회당 스페셜 티켓
    baseSssPlusRate: 0.01, // 🔥 1~73뽑 기본 SSS+ 확률(%) — 0.0001 (10연차 약 0.1% · 사실상 0%에 수렴)
    softPityStart: 74,     // 74회째부터 SSS+ 확률이 1뽑마다 상승하기 시작 (소프트 천장)
    softPityStep: 4.0,     // (초보 상시 50뽑 천장용) 소프트 천장 1뽑당 상승폭 (%p)
    softPityStepPct: 6,    // 🎯 74뽑째부터 1뽑당 SSS+ 확률 상승폭 (%p) — 74뽑 6% → 75뽑 12% → 89뽑 96% → 90뽑 100%
    softPityStartPct: 6,   // 🎯 74뽑째 SSS+ 확률(%)
    softPityCap: 100,      // 소프트 천장 상한(%)
    fiftyFifty: 0.5,       // SSS+ 등장 시 픽업 확률 (나머지는 픽뚫 → 확천)
    suppFiftyFifty: 0.75,  // 🌠 장비 최고 등급 등장 시 픽업 확률 — 75% 픽업 / 25% 픽뚫 (픽뚫 후 확천 유지)
    guaranteePulls: 160,   // 픽뚫 1회 이후 최대 160뽑 안에 픽업 확정
    costSingle: 1,         // 1회 뽑기 티켓
    costTen: 10,           // 10회 뽑기 티켓
    freeChargeTickets: 20, // 무료 충전 1회당 픽업 티켓
    freeChargeStdTickets: 20, // 무료 충전 1회당 상시 티켓
    freeChargeGems: 1600,  // 무료 충전 1회당 은하옥
    gemPerTicket: 160,     // 은하옥 160개 = 티켓 1장 (1,600개 = 10장) — 픽업/상시 공통
    staminaMax: 100,       // ⚡ 번개 에너지 자동 충전 상한 (100 미만일 때만 10분마다 +1 충전)
    staminaCap: 300,       // ⚡ 번개 에너지 보유 상한 — 보상 적립은 300/100 을 넘지 않음
    staminaIntervalMs: 600000, // ⚡ 번개 에너지 자동 충전 간격 10분
    staminaCost: { easy: 10, normal: 15, hard: 20 }, // ⚡ 카드 배틀 난이도별 소모량 (쉬움 10 · 보통 15 · 어려움 20)
    gemPerSuppTicket: 160, // 은하옥 160개 = 장비(광휘) 티켓 1장 (1,600개 = 10장)
    startSuppTickets: 0,   // 🌠 장비 뽑기 전용 티켓 지급량 (신규 계정)
    startTickets: 0,       // 신규 가입 초기 픽업 티켓 0장
    startStdTickets: 30,   // 신규 가입 초기 상시 티켓 30장
    startGems: 0,          // 신규 가입 초기 은하옥 0개
    startCredits: 800,     // 🪙 v188 신규 가입 초기 성운 크레딧 (육성·편의·꾸미기 전용 재화)
    stdCostTenBeginner: 7, // 🌌 상시 배너 초보 할인(첫 상시 SSS+ 획득 전) 10연차 티켓
    stdPityBeginner: 50,   // 🌌 상시 배너 초보 천장(첫 상시 SSS+ 획득 전) 50뽑
    cardCap: 600,          // 📦 보유 카드 총 장수 상한 (중복 포함) — 넘으면 뽑기 불가 (v205: 200 → 600)
    enhanceMax: 10,        // ⚡ 카드 강화 최대 레벨 (+10)
    // ♻️ 등급별 카드 1장 분해 보상 (<i class="jade" aria-hidden="true"></i>)
    dismantleGems: { 'E': 2, 'D': 4, 'C': 7, 'B': 10, 'A': 15, 'S': 25, 'SS': 45, 'SSS': 80, 'SSS+': 150,
                     '★1': 20, '★2': 40, '★3': 80, '★4': 150, '★5': 300 },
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
    subtitle: '황태자가 되기 싫습니다 — ASTRA PICK UP',
    featuredId: 'sssp_01',
    period: '상시 진행 중 · 실제 결제 없음(시뮬레이션)',
    note: 'ASTRA 등장 시 50% 확률로 픽업. 픽뚫 시 다음 ASTRA는 확천.'
  };

  /* ── 카드 풀 (102장 — 사진 101장 + 동영상 1장, 플레이스홀더 없음) ─────────────
   *  기존 지정 15장: E 2 · D 2 · C 2 · A 5 · S 1 · SSS 1 · SSS+ 2  (등급 유지)
   *  추가 76장: 임시로 전부 SS 등급 배정 (B 등급은 현재 0장 → 뽑기 엔진이 활성 등급으로 안전 대체)
   *  관리자(👑 Singmingee)는 /gacha/cardOverrides · /gacha/customCards 로 언제든 수정 가능
   * -------------------------------------------------------------------- */
  global.CARD_POOL = [
    /* SSS+ · 12장 (픽업 2 + 픽뚫/상시 8 + 영상 1 + 융합형 1)
     *  · offBanner: true  → 🌌 상시(픽뚫) 풀에 기본 포함 (관리자 👑 편집에서 언제든 ON/OFF)
     *  · 🌌 상시 배너 프리뷰에서는 사진을 노출하지 않고 글씨만 보여 줍니다.
     *  · sssp_vid_01 = 동영상 카드(mp4 · 1280×720 · 2초 · 0.35MB) — 픽뚫 풀이 아닌 일반 SSS+ */
    { id: 'sssp_01', name: '안경 쓴 천재 마법사', title: '황태자가 되기 싫습니다', grade: 'SSS+', element: 'wind', featured: true, img: 'assets/cards/sssp_01.jpg' },
    { id: 'sssp_02', name: '북부대공의 반려용', title: '되기로 했습니다', grade: 'SSS+', element: 'ice', featured: false, img: 'assets/cards/sssp_02.jpg' },
    { id: 'sssp_vid_01', name: '스위스 후드 댄스 듀오', title: '하얀 스튜디오 위 2초의 합', grade: 'SSS+', element: 'wind', featured: false, offBanner: false, mediaType: 'video', img: 'assets/cards/sssp_vid_01.mp4' },

    /* SSS+ · 픽뚫(상시) 한정 8장 */
    { id: 'sssp_off_01', name: '워터밤 하트 장인', title: '무대 위 땀과 손가락 하트', grade: 'SSS+', element: 'lightning', featured: false, offBanner: true, bannerRole: 'pikddul', img: 'assets/cards/sssp_off_01.jpg', fit: 'contain' },
    { id: 'sssp_off_02', name: '개꿀쌉야르 고양이단', title: '개꿀쌉야르인 상황', grade: 'SSS+', element: 'imaginary', featured: false, offBanner: true, bannerRole: 'pikddul', img: 'assets/cards/sssp_off_02.jpg' },
    { id: 'sssp_off_03', name: '뽀뽀해 줄께~!!', title: '피할 수 없는 애정 공세', grade: 'SSS+', element: 'wind', featured: false, offBanner: true, bannerRole: 'pikddul', img: 'assets/cards/sssp_off_03.jpg', fit: 'contain' },
    { id: 'sssp_off_04', name: '오은영 선생님 FaceTime', title: '지금 바로 상담이 필요합니다', grade: 'SSS+', element: 'lightning', featured: false, offBanner: true, bannerRole: 'pikddul', img: 'assets/cards/sssp_off_04.jpg', fit: 'contain' },
    { id: 'sssp_off_05', name: '정은이와 키스권', title: '유효기간 2099.07.20까지', grade: 'SSS+', element: 'fire', featured: false, offBanner: true, bannerRole: 'pikddul', img: 'assets/cards/sssp_off_05.jpg' },
    { id: 'sssp_off_06', name: '푸히히 아따따', title: '에베베베 피히', grade: 'SSS+', element: 'wind', featured: false, offBanner: true, bannerRole: 'pikddul', img: 'assets/cards/sssp_off_06.jpg', fit: 'contain' },
    { id: 'sssp_off_07', name: '유리구두의 공주', title: '자정 전까지만 허락된 왕궁의 주인', grade: 'SSS+', element: 'imaginary', featured: false, offBanner: true, bannerRole: 'pikddul', img: 'assets/cards/sssp_off_07.jpg', fit: 'contain' },
    { id: 'sssp_off_08', name: '북부대공의 반려늑대', title: '북부대공의 반려늑대가 되었습니다', grade: 'SSS+', element: 'ice', featured: false, offBanner: false, bannerRole: 'standard', img: 'assets/cards/sssp_off_08.jpg' },
    /* 🆕 문성민 × 이로하 융합형 — 관리자 👑 편집에서 픽업·복각으로 바로 지정할 수 있습니다 (offBanner:false → 픽뚫 풀 미포함, 한정과 같은 100% 스탯) */
    { id: 'sssp_fusion_01', name: '문성민 × 이로하 융합형', title: '혜성 흑랑: 일광의 인연 — 슈퍼 ㄹㅈㄷ 히어로 융합체', grade: 'SSS+', element: 'wind', featured: false, offBanner: false, bannerRole: 'standard', position: 'dealer', img: 'assets/cards/sssp_fusion_01.jpg', fit: 'contain' },
    /* 🎀 교정의 마법소녀 — 기본 비공개(hidden) · 👑 편집에서만 보이고, 공개를 켜거나 픽업/복각으로 지정하면 정상 등장
     *  · hidden: true → 뽑기 풀 · 미보유 도감 · 일반 배너에 절대 나오지 않습니다 (픽뚫(상시) 풀도 제외)
     *  · 고유 스킬 「크로스 하트 가드」 — data/skills.js 참고 (보호막 + 반격 태세 + 방어 강화) */
    { id: 'sssp_magical_01', name: '교정의 마법소녀', title: '[한정] 크로스 하트 Ver. · No.0417', grade: 'SSS+', element: 'imaginary', featured: false, offBanner: false, hidden: true, position: 'support', img: 'assets/cards/sssp_magical_01.jpg' },

    /* SSS · 2장 */
    { id: 'sss_01', name: '황태자 전하', title: '왜 거기서 그러고 계십니까?', grade: 'SSS', element: 'ice', featured: false, img: 'assets/cards/sss_01.jpg' },
    { id: 'sss_06', name: '사륜안 만화경', title: '눈을 마주치면 끝나는 무한 환술', grade: 'SSS', element: 'imaginary', featured: false, img: 'assets/cards/sss_06.jpg', fit: 'contain' },

    /* SS · 76장 */
    { id: 'a_06', name: '드럼스틱 준비 운동', title: '체육 시간의 시작', grade: 'SS', element: 'quantum', featured: false, img: 'assets/cards/a_06.jpg', fit: 'contain' },
    { id: 'a_07', name: '활짝 웃음 보너스', title: '오늘의 행복 두 배', grade: 'SS', element: 'quantum', featured: false, img: 'assets/cards/a_07.jpg', fit: 'contain' },
    { id: 'a_08', name: '드럼스틱 인중 3호', title: '3대 밸런스 대회 우승', grade: 'SS', element: 'fire', featured: false, img: 'assets/cards/a_08.jpg', fit: 'contain' },
    { id: 'a_09', name: '말간 안경 후드', title: '교실 최강 집중력', grade: 'SS', element: 'physical', featured: false, img: 'assets/cards/a_09.jpg' },
    { id: 'a_10', name: '교실의 모험가', title: '무슨 일이든 일단 재밌게', grade: 'SS', element: 'quantum', featured: false, img: 'assets/cards/a_10.jpg', fit: 'contain' },
    { id: 'a_11', name: '교실 동아리', title: '함께라서 더 즐거워', grade: 'SS', element: 'wind', featured: false, img: 'assets/cards/a_11.jpg' },
    { id: 'a_12', name: '신문 홍보 대사', title: '이 기사 한 번 읽어 보세요', grade: 'SS', element: 'ice', featured: false, img: 'assets/cards/a_12.jpg', fit: 'contain' },
    { id: 'a_13', name: '후드 속의 꿈', title: '수업 중 우주 여행', grade: 'SS', element: 'ice', featured: false, img: 'assets/cards/a_13.jpg' },
    { id: 'a_14', name: '흔들린 웃음', title: '초점보다 웃음이 먼저', grade: 'SS', element: 'quantum', featured: false, img: 'assets/cards/a_14.jpg', fit: 'contain' },
    { id: 'a_15', name: '흔들린 웃음 · 리프라이즈', title: '다시 찍어도 웃음은 그대로', grade: 'SS', element: 'quantum', featured: false, img: 'assets/cards/a_15.jpg', fit: 'contain' },
    { id: 'b_01', name: '눈맞춤 직캠', title: '화질이 아쉬운 순간', grade: 'SS', element: 'lightning', featured: false, img: 'assets/cards/b_01.jpg', fit: 'contain' },
    { id: 'b_02', name: '정면 무표정', title: '무보정 일반인 각도', grade: 'SS', element: 'wind', featured: false, img: 'assets/cards/b_02.jpg', fit: 'contain' },
    { id: 'b_03', name: '천장 보고 놀란 사람', title: '위에서 뭐가 보여?', grade: 'SS', element: 'physical', featured: false, img: 'assets/cards/b_03.jpg', fit: 'contain' },
    { id: 'b_04', name: '오리 입술 각도', title: '위에서 찍으면 다 이렇다', grade: 'SS', element: 'quantum', featured: false, img: 'assets/cards/b_04.jpg', fit: 'contain' },
    { id: 'b_05', name: '트레이닝복 함박웃음', title: '웃음만큼은 진심', grade: 'SS', element: 'fire', featured: false, img: 'assets/cards/b_05.jpg', fit: 'contain' },
    { id: 'b_06', name: '드럼스틱 인중 2호', title: '교복 입고도 밸런스 장인', grade: 'SS', element: 'ice', featured: false, img: 'assets/cards/b_06.jpg', fit: 'contain' },
    { id: 'b_07', name: '의자에 털썩', title: '편한 게 최고의 자세', grade: 'SS', element: 'wind', featured: false, img: 'assets/cards/b_07.jpg', fit: 'contain' },
    { id: 'b_08', name: '헉! 사이드', title: '뒤에서 누가 부를 때', grade: 'SS', element: 'lightning', featured: false, img: 'assets/cards/b_08.jpg' },
    { id: 'b_09', name: '하기 싫은 사람', title: '나 잘했지? 칠판 앞에서', grade: 'SS', element: 'ice', featured: false, img: 'assets/cards/b_09.jpg', fit: 'contain' },
    { id: 'b_10', name: '헤드폰 게이머', title: '한 판만 더 하면 돼', grade: 'SS', element: 'physical', featured: false, img: 'assets/cards/b_10.jpg', fit: 'contain' },
    { id: 'b_11', name: '보드에 기대 하', title: '무념무상 한 글자', grade: 'SS', element: 'imaginary', featured: false, img: 'assets/cards/b_11.jpg', fit: 'contain' },
    { id: 'b_12', name: '교실 옆태', title: '친구들 사이에서 피식', grade: 'SS', element: 'physical', featured: false, img: 'assets/cards/b_12.jpg' },
    { id: 'c_03', name: '버스 위의 여신', title: '머리 만지는 시크 포즈', grade: 'SS', element: 'ice', featured: false, img: 'assets/cards/c_03.jpg' },
    { id: 'c_04', name: '버스 위의 시선', title: '창밖을 바라보는 듯', grade: 'SS', element: 'physical', featured: false, img: 'assets/cards/c_04.jpg' },
    { id: 'c_05', name: '달러 선글라스', title: '돈을 보는 안목', grade: 'SS', element: 'fire', featured: false, img: 'assets/cards/c_05.jpg' },
    { id: 'c_06', name: '볼따구 잡기', title: '탱글함은 인정', grade: 'SS', element: 'physical', featured: false, img: 'assets/cards/c_06.jpg', fit: 'contain' },
    { id: 'c_07', name: '위에서 내려다봄', title: '도도함 200% 업그레이드', grade: 'SS', element: 'wind', featured: false, img: 'assets/cards/c_07.jpg', fit: 'contain' },
    { id: 'c_08', name: '트레이닝복 미소', title: '오늘도 무난하게 멋짐', grade: 'SS', element: 'quantum', featured: false, img: 'assets/cards/c_08.jpg', fit: 'contain' },
    { id: 'c_09', name: '옅은 미소', title: '기분 좋은 날의 표정', grade: 'SS', element: 'wind', featured: false, img: 'assets/cards/c_09.jpg', fit: 'contain' },
    { id: 'c_10', name: '내려다보는 새침', title: '천장을 등지고 서 있다', grade: 'SS', element: 'imaginary', featured: false, img: 'assets/cards/c_10.jpg', fit: 'contain' },
    { id: 'c_11', name: '진지한 옆태', title: '노트북에 집중한 순간', grade: 'SS', element: 'imaginary', featured: false, img: 'assets/cards/c_11.jpg', fit: 'contain' },
    { id: 'c_12', name: '턱 괴고 생각 중', title: '오늘 점심 뭐 먹지', grade: 'SS', element: 'physical', featured: false, img: 'assets/cards/c_12.jpg' },
    { id: 'c_13', name: '회색 후드의 숙연함', title: '아무 생각 안 하고 싶은 날', grade: 'SS', element: 'wind', featured: false, img: 'assets/cards/c_13.jpg', fit: 'contain' },
    { id: 'c_14', name: '폰 보는 옆모습', title: '화면 속 세상이 더 좋아', grade: 'SS', element: 'quantum', featured: false, img: 'assets/cards/c_14.jpg' },
    { id: 'd_03', name: '보라빛 놀람', title: '어? 진짜?', grade: 'SS', element: 'imaginary', featured: false, img: 'assets/cards/d_03.jpg' },
    { id: 'd_04', name: '보라빛 눈치', title: '옆에서 슬쩍 관찰 중', grade: 'SS', element: 'lightning', featured: false, img: 'assets/cards/d_04.jpg' },
    { id: 'd_05', name: '손가락 틈 관찰자', title: '숨바꼭질은 아직 안 끝났어', grade: 'SS', element: 'ice', featured: false, img: 'assets/cards/d_05.jpg' },
    { id: 'd_06', name: '버스 등원 꿀잠', title: '깨우지 마세요', grade: 'SS', element: 'imaginary', featured: false, img: 'assets/cards/d_06.jpg' },
    { id: 'd_07', name: '물음표 사복', title: '뭐지? 이게 맞나?', grade: 'SS', element: 'wind', featured: false, img: 'assets/cards/d_07.jpg', fit: 'contain' },
    { id: 'd_08', name: '책상에 기대서 우?', title: '수업 끝나면 저도 꿀잠', grade: 'SS', element: 'ice', featured: false, img: 'assets/cards/d_08.jpg', fit: 'contain' },
    { id: 'd_09', name: '헛웃음 그린 보드', title: "그냥 '하' 하고 웃었다", grade: 'SS', element: 'fire', featured: false, img: 'assets/cards/d_09.jpg', fit: 'contain' },
    { id: 'd_10', name: '왜? 대형 문진표', title: '얼굴에 크게 적힌 의문', grade: 'SS', element: 'fire', featured: false, img: 'assets/cards/d_10.jpg', fit: 'contain' },
    { id: 'd_11', name: '눈물 젖은 책상', title: 'ㅠㅠㅠㅠㅠ...', grade: 'SS', element: 'fire', featured: false, img: 'assets/cards/d_11.jpg', fit: 'contain' },
    { id: 'd_12', name: '배에서 크르릉', title: '출출함은 숨길 수 없다', grade: 'SS', element: 'quantum', featured: false, img: 'assets/cards/d_12.jpg' },
    { id: 'd_13', name: '픽셀 선글라스', title: '해상도가 낮아진 안경', grade: 'SS', element: 'ice', featured: false, img: 'assets/cards/d_13.jpg' },
    { id: 'd_14', name: '새침한 둥근 안경', title: '삐진 듯 아닌 듯', grade: 'SS', element: 'fire', featured: false, img: 'assets/cards/d_14.jpg', fit: 'contain' },
    { id: 'e_03', name: '눈알 클로즈업', title: '코앞에서 지켜보는 중', grade: 'SS', element: 'lightning', featured: false, img: 'assets/cards/e_03.jpg', fit: 'contain' },
    { id: 'e_04', name: '흔들린 트레이닝복', title: '빛의 속도로 지나감', grade: 'SS', element: 'ice', featured: false, img: 'assets/cards/e_04.jpg', fit: 'contain' },
    { id: 'e_05', name: '이빨 활짝', title: '치과 가기 직전 표정', grade: 'SS', element: 'imaginary', featured: false, img: 'assets/cards/e_05.jpg', fit: 'contain' },
    { id: 'e_06', name: '입에 손가락', title: '뭐라도 물고 있어야', grade: 'SS', element: 'imaginary', featured: false, img: 'assets/cards/e_06.jpg', fit: 'contain' },
    { id: 'e_07', name: '너 지목됐어', title: '손가락 하나로 충분해', grade: 'SS', element: 'lightning', featured: false, img: 'assets/cards/e_07.jpg', fit: 'contain' },
    { id: 'e_08', name: '옆모습 반쪽', title: '화면 밖은 상상에 맡겨', grade: 'SS', element: 'quantum', featured: false, img: 'assets/cards/e_08.jpg', fit: 'contain' },
    { id: 'e_09', name: '뭔가 가린 눈', title: '초점은 어디로 갔나', grade: 'SS', element: 'ice', featured: false, img: 'assets/cards/e_09.jpg', fit: 'contain' },
    { id: 'e_10', name: '초근접 안구', title: '눈동자 속 우주 관측', grade: 'SS', element: 'lightning', featured: false, img: 'assets/cards/e_10.jpg', fit: 'contain' },
    { id: 'e_11', name: '천장 명상 중', title: '잠시 명상 후 돌아옵니다', grade: 'SS', element: 'imaginary', featured: false, img: 'assets/cards/e_11.jpg', fit: 'contain' },
    { id: 'e_12', name: '혀 내밀기 대장', title: '카메라와의 거리 0cm', grade: 'SS', element: 'physical', featured: false, img: 'assets/cards/e_12.jpg' },
    { id: 'e_13', name: '메롱 안경', title: '장난기 한 스푼', grade: 'SS', element: 'lightning', featured: false, img: 'assets/cards/e_13.jpg', fit: 'contain' },
    { id: 'e_14', name: '삐죽 입술', title: '볼매력 폭발 직전', grade: 'SS', element: 'lightning', featured: false, img: 'assets/cards/e_14.jpg', fit: 'contain' },
    { id: 's_02', name: '교실의 변신왕', title: '오늘의 컨셉은 긴 머리', grade: 'SS', element: 'imaginary', featured: false, img: 'assets/cards/s_02.jpg', fit: 'contain' },
    { id: 's_03', name: '하늘 아래 모자 소년', title: '오늘의 날씨는 최고', grade: 'SS', element: 'imaginary', featured: false, img: 'assets/cards/s_03.jpg' },
    { id: 's_04', name: '창가의 수업 시간', title: '조용히 흐르는 오후', grade: 'SS', element: 'fire', featured: false, img: 'assets/cards/s_04.jpg', fit: 'contain' },
    { id: 's_05', name: '오후의 교실', title: '잠시 멍 때려도 괜찮아', grade: 'SS', element: 'quantum', featured: false, img: 'assets/cards/s_05.jpg', fit: 'contain' },
    { id: 's_06', name: '만화 속 주인공', title: '현실에 그린 이펙트', grade: 'SS', element: 'physical', featured: false, img: 'assets/cards/s_06.jpg' },
    { id: 's_07', name: '운동장의 청춘', title: '하늘 높이 웃어 보자', grade: 'SS', element: 'physical', featured: false, img: 'assets/cards/s_07.jpg' },
    { id: 's_08', name: '벚꽃 브이', title: '봄바람과 함께 브이', grade: 'SS', element: 'fire', featured: false, img: 'assets/cards/s_08.jpg' },
    { id: 's_09', name: '파란 불빛 감탄', title: '와아— 빛나는 밤', grade: 'SS', element: 'fire', featured: false, img: 'assets/cards/s_09.jpg' },
    { id: 'ss_01', name: '레드 카펫 놀람', title: '조명 아래 주인공', grade: 'SS', element: 'lightning', featured: false, img: 'assets/cards/ss_01.jpg' },
    { id: 'ss_02', name: '사복의 완성', title: '교복 벗고 갈아입는 순간', grade: 'SS', element: 'fire', featured: false, img: 'assets/cards/ss_02.jpg' },
    { id: 'ss_03', name: '물음표의 사복', title: '오늘 내 옷 어때?', grade: 'SS', element: 'lightning', featured: false, img: 'assets/cards/ss_03.jpg', fit: 'contain' },
    { id: 'ss_04', name: '버스 위의 변신', title: '가발 하나로 두 사람', grade: 'SS', element: 'wind', featured: false, img: 'assets/cards/ss_04.jpg' },
    { id: 'ss_05', name: '셀카 장인', title: '각도는 내가 정한다', grade: 'SS', element: 'physical', featured: false, img: 'assets/cards/ss_05.jpg' },
    { id: 'ss_06', name: '교실의 드라마틱', title: '의자에 기대서 인생 한숨', grade: 'SS', element: 'physical', featured: false, img: 'assets/cards/ss_06.jpg', fit: 'contain' },
    { id: 'sss_02', name: '천둥 드러머', title: '드럼스틱이 번개를 부른다', grade: 'SS', element: 'lightning', featured: false, img: 'assets/cards/sss_02.jpg', fit: 'contain' },
    { id: 'sss_03', name: '광대 승천 각도', title: '자신감 하늘 높이', grade: 'SS', element: 'ice', featured: false, img: 'assets/cards/sss_03.jpg', fit: 'contain' },
    { id: 'sss_04', name: '캠퍼스의 시선', title: '모두를 내려다보는 눈빛', grade: 'SS', element: 'fire', featured: false, img: 'assets/cards/sss_04.jpg', fit: 'contain' },
    { id: 'sss_05', name: '쌍둥이의 유혹', title: '두 배로 다가온다', grade: 'SS', element: 'lightning', featured: false, img: 'assets/cards/sss_05.jpg', fit: 'contain' },

    /* S · 1장 */
    { id: 's_01', name: '쓰레기라도 괜찮아 · 스페셜', title: '스페셜 에디션으로 다시 태어나다', grade: 'S', element: 'quantum', featured: false, img: 'assets/cards/s_01.jpg' },

    /* A · 5장 */
    { id: 'a_01', name: '신데렐라 피규어', title: '유리 구두는 내 차지', grade: 'A', element: 'fire', featured: false, img: 'assets/cards/a_01.jpg', fit: 'contain' },
    { id: 'a_02', name: '쓰레기라도 괜찮아', title: '그래도 너는 괜찮아', grade: 'A', element: 'ice', featured: false, img: 'assets/cards/a_02.jpg' },
    { id: 'a_03', name: '교실의 따봉', title: '오늘도 최고로 인정!', grade: 'A', element: 'physical', featured: false, img: 'assets/cards/a_03.jpg', fit: 'contain' },
    { id: 'a_04', name: '화남의 턱', title: '각도가 곧 분노다', grade: 'A', element: 'physical', featured: false, img: 'assets/cards/a_04.jpg', fit: 'contain' },
    { id: 'a_05', name: '만화경 헤드셋', title: '세상이 예술로 보이는 이유', grade: 'A', element: 'wind', featured: false, img: 'assets/cards/a_05.jpg', fit: 'contain' },

    /* C · 2장 */
    { id: 'c_01', name: '안경 왜곡 렌즈', title: '세상이 두 배로 웃겨 보여', grade: 'C', element: 'imaginary', featured: false, img: 'assets/cards/c_01.jpg', fit: 'contain' },
    { id: 'c_02', name: '거울 대칭 모은 눈', title: '왼쪽도 오른쪽도 나', grade: 'C', element: 'quantum', featured: false, img: 'assets/cards/c_02.jpg', fit: 'contain' },

    /* D · 2장 */
    { id: 'd_01', name: '안경 활짝 미소', title: '오늘의 행복 게이지 풀충전', grade: 'D', element: 'wind', featured: false, img: 'assets/cards/d_01.jpg' },
    { id: 'd_02', name: '드럼스틱 인중 밸런서', title: '인중 위 1g의 집중력', grade: 'D', element: 'fire', featured: false, img: 'assets/cards/d_02.jpg', fit: 'contain' },

    /* E · 2장 */
    { id: 'e_01', name: '책상 수면 마스터', title: '꿈속에서도 숙제 중', grade: 'E', element: 'lightning', featured: false, img: 'assets/cards/e_01.jpg', fit: 'contain' },
    { id: 'e_02', name: '외계인 대두', title: '지구 정복은 내일부터', grade: 'E', element: 'quantum', featured: false, img: 'assets/cards/e_02.jpg', fit: 'contain' }
  ];
})(typeof window !== 'undefined' ? window : globalThis);
