# assets/cards · 카드 일러스트 폴더

카드 ID와 같은 이름으로 이미지를 넣으면 됩니다.

```
assets/cards/sssp_01.webp   ← 루미나 (SSS+, 픽업)
assets/cards/sss_01.png     ← 리제 (SSS)
assets/cards/e_04.jpg       ← 유키 (E)
```

- 지원 확장자: `.webp` (권장) · `.png` · `.jpg` · `.jpeg`
- 권장 비율 **3:4** (예: 900×1200), 카드 상단 1/3에 얼굴이 오게
- 넣은 뒤 `data/pool.js`의 해당 `img` 값을 `'assets/cards/sssp_01.webp'` 처럼 지정하세요.
- 또는 `data/pool.js`의 `GAME_CONFIG.autoDetectArt = true` 로 바꾸면 파일명만 맞춰도 자동으로 찾습니다.
- 사이트 상단 **[🖼️ 카드 이미지]** 모달에서 업로드해 미리보기 테스트도 가능합니다(브라우저 저장).
