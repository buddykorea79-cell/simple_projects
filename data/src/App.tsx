import { useCallback, useEffect, useState } from 'react';
import { useDataStore, type WorkspaceStep } from './store';
import { ImportMerge } from './components/ImportMerge';
import { TableEditor } from './components/TableEditor';
import { Visualizer } from './components/Visualizer';
import { Guide } from './components/Guide';
import { Icon } from './components/Icon';

const GUIDE_SEEN = 'donkey-data-guide-seen';

export default function App() {
  const { step, setStep, sources, table } = useDataStore();
  const [guideOpen, setGuideOpen] = useState(false);

  useEffect(() => {
    try {
      if (!localStorage.getItem(GUIDE_SEEN)) {
        setGuideOpen(true);
        localStorage.setItem(GUIDE_SEEN, '1');
      }
    } catch {
      /* 저장소 사용 불가 환경 무시 */
    }
  }, []);

  const closeGuide = useCallback(() => setGuideOpen(false), []);

  const steps: { id: WorkspaceStep; no: number; label: string; meta: string }[] = [
    {
      id: 'import',
      no: 1,
      label: '폴더 · 파일 병합',
      meta: sources.length ? `${sources.filter(s => s.enabled).length}개 선택됨` : '불러오기',
    },
    {
      id: 'edit',
      no: 2,
      label: '컬럼 편집 · 저장',
      meta: table
        ? `${table.rows.length.toLocaleString()}행 × ${table.headers.length}열`
        : '아직 없음',
    },
    {
      id: 'visualize',
      no: 3,
      label: '다양한 시각화',
      meta: table ? table.title : '8종 차트',
    },
  ];

  return (
    <div className="app">
      <header className="topbar">
        <a className="home-link" href="../" title="동키의 잡동사니로 돌아가기">
          <Icon name="back" size={18} />
          <span>동키의 잡동사니</span>
        </a>
        <div className="brand">
          <span className="brand-mark">
            <Icon name="layers" size={21} />
          </span>
          <h1>데이터 공방</h1>
        </div>
        <div className="top-actions">
          <button
            type="button"
            className="btn ghost sm"
            onClick={() => setGuideOpen(true)}
          >
            <Icon name="help" size={17} />
            <span className="hide-sm">사용 방법</span>
          </button>
        </div>
      </header>

      <nav className="steps-nav" aria-label="진행 단계">
        {steps.map(s => (
          <button
            key={s.id}
            type="button"
            className={step === s.id ? 'on' : ''}
            aria-current={step === s.id ? 'step' : undefined}
            onClick={() => setStep(s.id)}
          >
            <span className="step-no">{s.no}</span>
            <span className="step-text">
              <b>{s.label}</b>
              <small>{s.meta}</small>
            </span>
          </button>
        ))}
      </nav>

      <main className="content">
        {step === 'import' && <ImportMerge />}
        {step === 'edit' && <TableEditor />}
        {step === 'visualize' && <Visualizer />}
      </main>

      <footer className="foot">
        데이터 공방 · 모든 파일 병합·편집·시각화는 서버 전송 없이 이 브라우저에서만 처리돼요 ·{' '}
        <a href="../">동키의 잡동사니</a>
      </footer>

      {guideOpen && <Guide onClose={closeGuide} />}
    </div>
  );
}
