import type { MergeConfig, SourceItem } from '../types';
import { parseCsvOrTsvToRawRows } from './io';

export interface SampleBundle {
  id: string;
  label: string;
  description: string;
  sources: SourceItem[];
  recommendedMerge: Partial<MergeConfig>;
}

const SEOUL_CSV = `월,카테고리,상품명,판매수량,단가,고객만족도
2026-01,노트북,울트라북 14,24,1450000,4.8
2026-01,모니터,와이드 QHD 27,38,420000,4.6
2026-01,주변기기,기계식 키보드,65,135000,4.9
2026-02,노트북,울트라북 14,29,1450000,4.7
2026-02,모니터,와이드 QHD 27,42,420000,4.7
2026-02,주변기기,무선 마우스,88,68000,4.5
2026-03,노트북,게이밍 프로 16,18,2100000,4.9
2026-03,모니터,4K 스튜디오 32,21,790000,4.8
2026-03,주변기기,기계식 키보드,74,135000,4.8
2026-04,노트북,울트라북 14,33,1450000,4.9
2026-04,모니터,와이드 QHD 27,45,420000,4.6
2026-04,주변기기,USB-C 허브,92,49000,4.4`;

const BUSAN_CSV = `월,카테고리,상품명,판매수량,단가,고객만족도
2026-01,노트북,울트라북 14,15,1450000,4.6
2026-01,모니터,와이드 QHD 27,26,420000,4.5
2026-01,주변기기,기계식 키보드,44,135000,4.8
2026-02,노트북,게이밍 프로 16,14,2100000,4.8
2026-02,모니터,4K 스튜디오 32,19,790000,4.7
2026-02,주변기기,무선 마우스,61,68000,4.6
2026-03,노트북,울트라북 14,22,1450000,4.7
2026-03,모니터,와이드 QHD 27,31,420000,4.6
2026-03,주변기기,USB-C 허브,58,49000,4.5
2026-04,노트북,게이밍 프로 16,17,2100000,4.9
2026-04,모니터,4K 스튜디오 32,24,790000,4.8
2026-04,주변기기,기계식 키보드,53,135000,4.7`;

const DAEGU_CSV = `월,카테고리,상품명,판매수량,단가,고객만족도
2026-01,노트북,울트라북 14,11,1450000,4.5
2026-01,모니터,와이드 QHD 27,20,420000,4.6
2026-01,주변기기,무선 마우스,49,68000,4.4
2026-02,노트북,울트라북 14,16,1450000,4.7
2026-02,모니터,와이드 QHD 27,25,420000,4.6
2026-02,주변기기,기계식 키보드,39,135000,4.8
2026-03,노트북,게이밍 프로 16,12,2100000,4.8
2026-03,모니터,4K 스튜디오 32,14,790000,4.7
2026-03,주변기기,USB-C 허브,46,49000,4.5
2026-04,노트북,울트라북 14,19,1450000,4.8
2026-04,모니터,와이드 QHD 27,28,420000,4.7
2026-04,주변기기,무선 마우스,55,68000,4.6`;

const HR_ROSTER_CSV = `사번,이름,부서,직급,입사연도
E101,김서연,전략기획,과장,2020
E102,이도현,제품개발,선임,2021
E103,박지우,제품개발,책임,2018
E104,최민수,영업마케팅,대리,2022
E105,정하은,영업마케팅,팀장,2017
E106,강우진,데이터팀,선임,2021
E107,윤채원,데이터팀,책임,2019
E108,한지훈,디자인,선임,2022
E109,오수빈,디자인,과장,2020
E110,서준호,영업마케팅,선임,2021
E111,임나연,전략기획,대리,2023
E112,조태양,제품개발,팀장,2016
E113,배지민,데이터팀,대리,2023
E114,신예진,디자인,대리,2024`;

const HR_PERF_CSV = `사번,완료프로젝트,매출기여(만원),동료평점
E101,6,14200,4.7
E102,9,18500,4.8
E103,11,24000,4.9
E104,7,16800,4.5
E105,12,31500,4.9
E106,8,15400,4.6
E107,10,22800,4.8
E108,6,11200,4.7
E109,8,14900,4.8
E110,9,21300,4.6
E111,5,9800,4.5
E112,14,35200,4.9
E113,7,12600,4.7
E114,4,8400,4.6`;

export function createSampleBundles(): SampleBundle[] {
  const ts = Date.now();
  return [
    {
      id: 'branch-sales',
      label: '지점별 매출 3개 파일 (세로 병합)',
      description: '서울·부산·대구 지점의 1~4월 판매 데이터를 출처 컬럼과 함께 세로로 합쳐 봅니다.',
      sources: [
        {
          id: `sample-${ts}-seoul`,
          fileName: '서울지점_매출.csv',
          rawRows: parseCsvOrTsvToRawRows(SEOUL_CSV),
          headerRowIndex: 0,
          useFirstRowAsHeader: true,
          enabled: true,
        },
        {
          id: `sample-${ts}-busan`,
          fileName: '부산지점_매출.csv',
          rawRows: parseCsvOrTsvToRawRows(BUSAN_CSV),
          headerRowIndex: 0,
          useFirstRowAsHeader: true,
          enabled: true,
        },
        {
          id: `sample-${ts}-daegu`,
          fileName: '대구지점_매출.csv',
          rawRows: parseCsvOrTsvToRawRows(DAEGU_CSV),
          headerRowIndex: 0,
          useFirstRowAsHeader: true,
          enabled: true,
        },
      ],
      recommendedMerge: {
        mode: 'append',
        appendScope: 'union',
        addSourceColumn: true,
        sourceColumnName: '지점파일',
      },
    },
    {
      id: 'hr-performance',
      label: '사원 명부 + 실적 2개 파일 (가로 Key 병합)',
      description: '사번 컬럼을 기준으로 인사 정보와 상반기 실적 데이터를 가로로 연결합니다.',
      sources: [
        {
          id: `sample-${ts}-roster`,
          fileName: '사원명부.csv',
          rawRows: parseCsvOrTsvToRawRows(HR_ROSTER_CSV),
          headerRowIndex: 0,
          useFirstRowAsHeader: true,
          enabled: true,
        },
        {
          id: `sample-${ts}-perf`,
          fileName: '상반기_실적.csv',
          rawRows: parseCsvOrTsvToRawRows(HR_PERF_CSV),
          headerRowIndex: 0,
          useFirstRowAsHeader: true,
          enabled: true,
        },
      ],
      recommendedMerge: {
        mode: 'join',
        joinKind: 'left',
      },
    },
  ];
}
