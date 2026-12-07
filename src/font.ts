// 본문 글꼴 Pretendard를 바깥 서버(jsDelivr)에서 받아 온다.
// - 주소: v1.3.9 태그에 고정한 원본 파일이다. '.min.css'는 jsDelivr가 요청 때 줄여서 만들어 주는 파일이라
//   내용이 달라질 수 있어 지문(integrity)을 걸 수 없다.
// - integrity: 받은 파일의 SHA-384가 이 값과 다르면 브라우저가 그 CSS를 버린다.
//   주소를 바꾸면 이 값도 다시 계산해야 한다. 틀리면 글꼴이 조용히 적용되지 않는다.
//   curl -s <주소> | openssl dgst -sha384 -binary | openssl base64 -A
export const BODY_FONT = {
  href: 'https://cdn.jsdelivr.net/gh/orioncactus/pretendard@v1.3.9/dist/web/variable/pretendardvariable-dynamic-subset.css',
  integrity: 'sha384-2nNKoOPayicGa+aRguOQuiZP+RqQ4G3jalfDeOgftkKD7zBM2gJXTwcFqCZltdv0',
}

// index.html에 <link rel="stylesheet">로 적으면 글꼴 서버가 답할 때까지 화면도 스크립트도 멈춘다.
// 스크립트로 붙인 스타일시트는 화면을 막지 않으므로, 먼저 styles.css의 시스템 글꼴로 그리고 도착하면 바뀐다.
export function loadBodyFont() {
  const link = document.createElement('link')
  link.rel = 'stylesheet'
  link.href = BODY_FONT.href
  link.integrity = BODY_FONT.integrity
  // 지문 검사는 다른 출처의 파일을 CORS로 받아야만 할 수 있다. 쿠키는 보내지 않는다.
  link.crossOrigin = 'anonymous'
  document.head.append(link)
}
