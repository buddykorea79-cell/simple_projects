# 영수증 모아찍기 — 동키의 7번째 잡동사니

코레일 승차권·버스·택시 영수증 사진(JPG·PNG 등)이나 PDF를 올리면 A4에 보기 좋게 모아
PDF로 내려받거나 바로 인쇄하는 페이지입니다. 로그인 없이 브라우저 안에서만 처리하며,
파일을 서버로 보내거나 저장하지 않습니다.

| 파일 | 내용 |
| --- | --- |
| `index.html` · `receipt.css` | 화면 |
| `receipt.js` | 불러오기(이미지·PDF), 여백 자동 자르기, 회전·순서 바꾸기, 미리보기, PDF·인쇄 |
| `layout.mjs` | A4 칸 배치·맞춤·페이지 나누기·여백 찾기 (순수 계산) |
| `tests/layout.test.mjs` | `npm test` 에서 도는 배치 테스트 |

- PDF 영수증은 [pdf.js](https://github.com/mozilla/pdf.js)로 쪽마다 그림으로 바꿔 넣습니다. 한글 CMap·표준 글꼴은 빌드 때 `vite.config.ts` 가 `dist/receipt/pdfjs/` 로 복사합니다.
- PDF 만들기는 [jsPDF](https://github.com/parallax/jsPDF)를 씁니다. 두 라이브러리 모두 필요할 때만 불러옵니다.
- 한 장에 1·2·3·4·6·8·9개, A4 세로·가로, 바깥 여백·칸 간격, 자르는 선, 번호를 고를 수 있습니다.
