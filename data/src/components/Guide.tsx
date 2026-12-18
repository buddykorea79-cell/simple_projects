import { useEffect } from 'react';
import { Icon } from './Icon';

export function Guide({ onClose }: { onClose(): void }) {
  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, [onClose]);

  return (
    <div className="modal-back" onClick={onClose}>
      <div
        className="modal guide"
        role="dialog"
        aria-modal="true"
        aria-labelledby="guide-title"
        onClick={e => e.stopPropagation()}
      >
        <header className="guide-head">
          <h2 id="guide-title">데이터 공방 사용 방법</h2>
          <button className="icon-btn" onClick={onClose} aria-label="닫기">
            <Icon name="x" />
          </button>
        </header>

        <div className="guide-body">
          <section className="guide-quick">
            <h3>3단계면 충분해요</h3>
            <ol className="steps">
              <li>
                <b>폴더 · 파일 불러오기 &amp; 병합</b>
                <span>
                  CSV, 엑셀(.xlsx/.xls/.ods), TSV, JSON 파일을 여러 개 고르거나 폴더를 통째로 끌어다 놓고 하나로 합쳐요.
                </span>
              </li>
              <li>
                <b>컬럼 편집 · 타이틀 수정 · 새 파일 저장</b>
                <span>
                  데이터 제목과 컬럼 이름을 바꾸고, 계산식·합치기·쪼개기·결측치 정리로 다듬은 뒤 CSV·엑셀·JSON 새 파일로 저장해요.
                </span>
              </li>
              <li>
                <b>8가지 차트로 시각화</b>
                <span>
                  막대·꺾은선·영역·파이·산점도·히스토그램·히트맵까지 자유롭게 그려 보고 고해상도 PNG·SVG·집계 CSV로 내려받아요.
                </span>
              </li>
            </ol>
          </section>

          <section>
            <h3>1. 세로 병합 vs 가로 Key 병합</h3>
            <ul>
              <li>
                <b>세로로 이어 붙이기 (행 병합)</b>: 지점별·월별 매출표처럼 같은 구조의 파일 여러 개를 아래로 쌓을 때 써요. 컬럼 이름이 조금 달라도 <em>합집합</em> 또는 <em>교집합</em>으로 깔끔하게 맞출 수 있어요.
              </li>
              <li>
                <b>기준 컬럼으로 합치기 (가로 Key 병합)</b>: 사원명부 + 실적표처럼 공통 키(<code>사번</code>, <code>ID</code> 등)를 기준으로 엑셀 VLOOKUP처럼 오른쪽에 열을 이어 붙입니다.
              </li>
              <li>
                <b>옆으로 나란히 붙이기</b>: 키 없이 행 번호(1행, 2행…) 순서대로 나란히 합칠 때 사용해요.
              </li>
            </ul>
          </section>

          <section>
            <h3>2. 컬럼 단위 편집 · 타이틀 수정</h3>
            <ul>
              <li>
                <b>타이틀 수정</b>: 상단 <em>데이터 타이틀</em>에서 파일 제목을 고치고, 내보낼 때 첫 줄에 제목 행을 넣을지 선택할 수 있어요.
              </li>
              <li>
                <b>컬럼 이름·순서·선택</b>: 컬럼 이름을 하나씩 고치고, 순서를 ◀/▶로 바꾸고, 불필요한 컬럼은 빼서 원하는 컬럼만 남깁니다.
              </li>
              <li>
                <b>새 컬럼 만들기</b>: 두 컬럼의 사칙연산·비율(%), 여러 컬럼 이어 붙이기, 구분자로 쪼개기, 일련번호 추가를 지원해요.
              </li>
              <li>
                <b>값 일괄 다듬기 &amp; 셀 직접 수정</b>: 찾아 바꾸기, 빈칸 채우기(0/평균/중앙값/윗행 값), 쉼표·통화기호 정리, 소수점 반올림을 한 번에 처리하고, 표의 셀을 더블 클릭해 바로 고칠 수 있어요.
              </li>
            </ul>
          </section>

          <section>
            <h3>3. 다양한 시각화 &amp; 저장</h3>
            <ul>
              <li>
                <b>8종 차트</b>: 세로 막대(묶음/누적), 가로 막대, 꺾은선, 영역, 파이/도넛, 산점도·버블(회귀 추세선·상관계수 <code>r</code>), 히스토그램(평균·중앙값선), 2차원 교차 히트맵을 제공합니다.
              </li>
              <li>
                <b>내보내기</b>: 차트 제목·부제목과 5가지 색상 테마를 고른 뒤 <em>2배 해상도 PNG</em>, <em>SVG 벡터</em>, <em>집계 데이터 CSV</em>로 내려받을 수 있어요.
              </li>
            </ul>
          </section>

          <div className="notice ok">
            <Icon name="sparkle" size={18} />
            <span>모든 파일과 데이터는 서버로 올라가지 않고, 이 브라우저 안에서만 안전하게 처리돼요.</span>
          </div>
        </div>
      </div>
    </div>
  );
}
