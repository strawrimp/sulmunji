const STORAGE_KEY = 'ai-compass-progress-v2';

/**
 * 질문 모델
 * - 코어 문항은 항상 노출되어 6개 점수축(chat/templates/automation/knowledge/communication/vibe)을 채웁니다.
 * - 분기 후속 문항(taskFocus/outputForm)은 직전 답(role/timeUse)을 바탕으로,
 *   결과 프롬프트에 끼워 넣을 변수({task},{output},{tool})를 수집합니다.
 * - options는 배열이거나 (answers) => 배열 형태의 함수일 수 있습니다(분기 옵션).
 * - showIf(answers)가 false면 렌더링/진행에서 제외됩니다(점수는 미답=0).
 */
const questions = [
  {
    id: 'role',
    type: 'chips',
    prompt: '요즘 나를 가장 잘 설명하는 역할은 무엇에 가까운가요?\n(일과 일상, 둘 다 포함해서 생각해도 돼요)',
    hint: '일하는 사람만이 아니라, 생활을 운영하는 사람으로도 골라보면 좋아요.',
    options: [
      { label: '직장인 / 팀원', value: 'worker', scores: { chat: 1, templates: 1 } },
      { label: '팀장 / 리더', value: 'leader', scores: { communication: 2, templates: 1 } },
      { label: '프리랜서 / 1인 사업', value: 'solo', scores: { automation: 1, vibe: 1 } },
      { label: '창작자 / 기획자', value: 'creator', scores: { knowledge: 1, templates: 1 } },
      { label: '학생 / 학습자', value: 'learner', scores: { knowledge: 2, chat: 1 } },
      { label: '개인 일정·생활 운영', value: 'life_ops', scores: { templates: 1, automation: 1, knowledge: 1 } }
    ]
  },
  {
    id: 'timeUse',
    type: 'chips',
    multi: true,
    prompt: '요즘 시간을 제일 많이 잡아먹는 일은 어떤 쪽인가요?',
    hint: '해당되는 걸 여러 개 골라도 좋아요.',
    options: [
      { label: '답장, 설명, 보고', value: 'comm', scores: { communication: 3, templates: 2 } },
      { label: '자료 찾기, 읽기, 요약', value: 'research', scores: { knowledge: 3, chat: 1 } },
      { label: '정리 안 된 메모와 할 일', value: 'organizing', scores: { knowledge: 3, templates: 1 } },
      { label: '반복 운영 업무', value: 'ops', scores: { automation: 3, templates: 2 } },
      { label: '무엇부터 시작할지 정하는 것', value: 'starting', scores: { chat: 3, knowledge: 1 } }
    ]
  },
  {
    // 분기 후속 1: role에 따라 옵션이 바뀜. {task} 변수를 수집.
    id: 'taskFocus',
    type: 'chips',
    prompt: '그중에서도, AI가 반쯤 대신해줬으면 하는 “구체적인 일” 하나를 골라볼까요?',
    hint: '딱 맞는 게 없으면 가장 비슷한 걸 고르고, 아래 칸에 직접 적어도 돼요.',
    showIf: (a) => Boolean(a.role),
    options: (a) => taskOptionsByRole[a.role] ?? taskOptionsByRole.worker,
    followUpText: {
      id: 'taskFocusText',
      placeholder: '예: 회의 끝나고 메모 정리해서 팀에 공유하는 일'
    }
  },
  {
    // 분기 후속 2: {output} 변수를 수집(산출물 형태). 전 역할 공통.
    id: 'outputForm',
    type: 'chips',
    prompt: '그 일의 결과로 보통 어떤 “결과물”을 만들게 되나요?',
    showIf: (a) => Boolean(a.taskFocus),
    options: [
      { label: '메시지 / 이메일 글', value: 'message', scores: { communication: 2, templates: 1 } },
      { label: '문서 / 보고서', value: 'doc', scores: { templates: 2, knowledge: 1 } },
      { label: '요약 / 정리 노트', value: 'summary', scores: { knowledge: 2, chat: 1 } },
      { label: '목록 / 표 / 일정', value: 'list', scores: { automation: 2, templates: 1 } },
      { label: '아이디어 / 초안', value: 'idea', scores: { chat: 2, knowledge: 1 } }
    ]
  },
  {
    id: 'friction',
    type: 'chips',
    multi: true,
    prompt: '“이건 해야 하는데 기운이 너무 빠진다” 싶은 구간은 어디인가요?',
    hint: '해당되는 걸 여러 개 골라도 좋아요.',
    options: [
      { label: '초안 잡기', value: 'drafting', scores: { chat: 3, templates: 1 } },
      { label: '정리와 구조화', value: 'structuring', scores: { knowledge: 3, chat: 1 } },
      { label: '반복 응대', value: 'replying', scores: { communication: 3, templates: 2 } },
      { label: '루틴 업무 처리', value: 'routine', scores: { automation: 3, templates: 1 } },
      { label: '새 툴 세팅', value: 'setup', scores: { chat: 1, vibe: -1 } }
    ]
  },
  {
    // 기존 repetition + communicationLoad 를 하나로 합친 코어 척도.
    id: 'repeatLoad',
    type: 'scale',
    prompt: '비슷한 말·설명·문서를 반복해서 만들거나, 답장·보고 같은 소통에 드는 피로가 어느 정도인가요?',
    labels: ['거의 없음', '꽤 크다'],
    scores(value) {
      return {
        communication: value,
        templates: value,
        automation: value >= 4 ? 2 : 0
      };
    }
  },
  {
    id: 'knowledgeChaos',
    type: 'scale',
    prompt: '메모, 자료, 아이디어가 흩어져 있어서 다시 찾거나 재사용하기 어려운 편인가요?',
    labels: ['정돈된 편', '많이 흩어져 있음'],
    scores(value) {
      return {
        knowledge: value,
        chat: value >= 4 ? 1 : 0
      };
    }
  },
  {
    id: 'automationReadiness',
    type: 'chips',
    prompt: '새로운 도구나 세팅을 배우는 데 대한 당신의 현재 모드는?',
    options: [
      { label: '최대한 쉽게, 거의 배우고 싶지 않다', value: 'easy', scores: { chat: 2, vibe: -2 } },
      { label: '쉬우면 시도 가능', value: 'light', scores: { templates: 2, automation: 1 } },
      { label: '조금 배우는 건 괜찮다', value: 'medium', scores: { automation: 2, vibe: 1 } },
      { label: '실험하고 익히는 편이다', value: 'high', scores: { automation: 2, vibe: 3 } }
    ]
  },
  {
    id: 'trustMode',
    type: 'chips',
    prompt: 'AI에게 맡긴다면 어떤 방식이 가장 편안한가요?',
    options: [
      { label: '내가 묻고, AI가 초안만 준다', value: 'assist', scores: { chat: 3 } },
      { label: '자주 쓰는 틀을 같이 만든다', value: 'template', scores: { templates: 3, communication: 1 } },
      { label: '반자동으로 반복 일을 줄인다', value: 'semi-auto', scores: { automation: 3 } },
      { label: '작은 도구나 앱도 만들어볼 수 있다', value: 'build', scores: { vibe: 4, automation: 1 } }
    ]
  },
  {
    id: 'toolStack',
    type: 'textarea',
    prompt: '지금 자주 쓰는 도구가 있다면 적어주세요.\n(결과 프롬프트를 당신 환경에 맞게 다듬는 데 써요)',
    optional: true,
    placeholder: '예: 카톡, 이메일, 구글 문서, 노션, 슬랙, Obsidian, 엑셀'
  },
  {
    id: 'experimentWindow',
    type: 'chips',
    prompt: '2주 안에 작은 실험을 한다면, 어느 정도까지 가능할까요?',
    options: [
      { label: '하루 5분 정도면 좋다', value: 'tiny', scores: { chat: 2, vibe: -1 } },
      { label: '하루 10~15분은 가능', value: 'small', scores: { templates: 2, automation: 1 } },
      { label: '한 번에 1~2시간도 가능', value: 'focused', scores: { automation: 2, vibe: 2 } },
      { label: '제대로 프로젝트처럼 해보고 싶다', value: 'project', scores: { vibe: 3, automation: 1 } }
    ]
  }
];

/**
 * role별 분기 옵션. value -> 결과 프롬프트에 들어갈 {task} 자연어 구절을 taskLabelMap에서 매핑.
 */
const taskOptionsByRole = {
  worker: [
    { label: '회의 정리·공유', value: 'meeting', scores: { knowledge: 1, templates: 1 } },
    { label: '이메일·메신저 응대', value: 'reply', scores: { communication: 2, templates: 1 } },
    { label: '자료 조사·정리', value: 'research', scores: { knowledge: 2 } },
    { label: '문서·보고 초안', value: 'report', scores: { chat: 1, templates: 1 } }
  ],
  leader: [
    { label: '팀 피드백·1on1 준비', value: 'feedback', scores: { communication: 2, chat: 1 } },
    { label: '보고·공유 정리', value: 'report', scores: { templates: 2 } },
    { label: '의사결정 포인트 정리', value: 'decision', scores: { knowledge: 2 } },
    { label: '업무 분배·일정', value: 'planning', scores: { automation: 1, templates: 1 } }
  ],
  solo: [
    { label: '고객 응대·제안', value: 'client', scores: { communication: 2, templates: 1 } },
    { label: '정산·운영 잡무', value: 'ops', scores: { automation: 2 } },
    { label: '콘텐츠 제작', value: 'content', scores: { chat: 1, knowledge: 1 } },
    { label: '일정·할 일 관리', value: 'planning', scores: { automation: 1, templates: 1 } }
  ],
  creator: [
    { label: '아이디어 발상', value: 'ideation', scores: { chat: 2 } },
    { label: '리서치·자료 수집', value: 'research', scores: { knowledge: 2 } },
    { label: '초안 작성', value: 'draft', scores: { chat: 2, templates: 1 } },
    { label: '편집·다듬기', value: 'editing', scores: { templates: 1, knowledge: 1 } }
  ],
  learner: [
    { label: '강의·자료 요약', value: 'summary', scores: { knowledge: 2, chat: 1 } },
    { label: '과제·리포트 작성', value: 'report', scores: { chat: 1, templates: 1 } },
    { label: '시험 정리·복습', value: 'review', scores: { knowledge: 2 } },
    { label: '개념 이해·질문', value: 'understand', scores: { chat: 2 } }
  ],
  life_ops: [
    { label: '일정·할 일 관리', value: 'planning', scores: { automation: 1, templates: 1 } },
    { label: '정보 검색·비교', value: 'research', scores: { knowledge: 2 } },
    { label: '메모·기록 정리', value: 'organizing', scores: { knowledge: 2 } },
    { label: '가계·반복 기록', value: 'ops', scores: { automation: 2 } }
  ]
};

const taskLabelMap = {
  meeting: '회의 내용을 정리해서 공유하는 일',
  reply: '이메일·메신저에 응대하는 일',
  research: '자료를 찾고 정리하는 일',
  report: '문서·보고 초안을 만드는 일',
  feedback: '팀 피드백·1on1을 준비하는 일',
  decision: '의사결정 포인트를 정리하는 일',
  planning: '일정과 할 일을 짜는 일',
  client: '고객 응대·제안을 쓰는 일',
  ops: '정산·운영 잡무를 처리하는 일',
  content: '콘텐츠를 만드는 일',
  ideation: '아이디어를 떠올리는 일',
  draft: '초안을 작성하는 일',
  editing: '글을 편집하고 다듬는 일',
  summary: '강의·자료를 요약하는 일',
  review: '시험·복습 내용을 정리하는 일',
  understand: '개념을 이해하고 질문하는 일',
  organizing: '메모와 기록을 정리하는 일'
};

const outputLabelMap = {
  message: '메시지/이메일',
  doc: '문서/보고서',
  summary: '요약 노트',
  list: '목록/표/일정',
  idea: '아이디어/초안'
};

/**
 * 추천 모드 카탈로그.
 * prompts: 응답자 맥락 변수({task}/{output}/{tool})를 끼워 넣을 복붙용 프롬프트.
 * firstStep: 진입장벽을 없애는 “지금 당장 한 걸음”.
 * beforeAfter: 체감 변화 한 줄.
 */
const recommendationCatalog = {
  chat: {
    key: 'chat',
    title: '초안 점화형 AI 사용',
    emoji: '📝',
    subtitle: '빈 화면을 넘기는 힘을 먼저 빌리기',
    why: '당신은 “무엇을 해야 할지 모르겠는 시작 구간”에서 에너지가 많이 빠지는 편입니다. 처음부터 자동화보다, 질문하기·초안 만들기·생각 정리 같은 가벼운 보조가 바로 체감될 가능성이 큽니다.',
    experiment: '2주 동안 하루 1번, 미루는 일 하나를 골라 AI에게 초안을 맡겨보세요.\n예: 답장 초안, 회의 정리 초안, 글 구조 초안, 오늘 할 일 우선순위.',
    toolStyle: '채팅 보조부터 시작',
    caution: '처음부터 앱 만들기보다, “내가 자주 시작 못 하는 일”에 붙이는 것이 더 효과적입니다.',
    firstStep: '지금 ChatGPT(또는 쓰는 AI 채팅)를 열고, 아래 첫 번째 프롬프트를 그대로 붙여넣어 보세요.',
    beforeAfter: '지금: 빈 화면 앞에서 20분 멈칫 → AI로: 30초 만에 고칠 초안 확보',
    prompts: [
      '나는 평소 {task}을(를) 자주 하는데, 매번 시작이 막혀. 이 일을 위한 {output} 초안을 만들어줘. 완벽하지 않아도 되니 바로 고칠 수 있게 핵심만 빠르게.',
      '방금 만든 초안에서 어색하거나 빠진 부분을 짚어주고, 더 자연스럽게 3가지 버전으로 다시 써줘.',
      '내가 {task}을(를) 할 때 매번 빠뜨리는 게 없도록, 다음부터 쓸 수 있는 체크리스트를 짧게 만들어줘.'
    ]
  },
  templates: {
    key: 'templates',
    title: '반복 응답·문서 템플릿화',
    emoji: '📚',
    subtitle: '같은 말을 다시 쓰는 시간을 줄이기',
    why: '비슷한 설명과 문서를 자주 반복한다면, AI의 가장 빠른 승리는 “대신 생각해주는 것”이 아니라 “매번 다시 쓰지 않게 만드는 것”입니다.',
    experiment: '자주 보내는 메시지 5개를 모아 템플릿으로 만들어보세요.\n예: 일정 조율, 안내 메시지, 소개 문구, 피드백 시작 문장, 제안서 뼈대.',
    toolStyle: '템플릿 + 채팅 조합',
    caution: '완전 자동 발송보다, 먼저 “초안 품질”과 “복붙 시간 단축”부터 확인하는 것이 안전합니다.',
    firstStep: '최근에 보낸 비슷한 {output} 2~3개를 복사해서, 아래 첫 번째 프롬프트와 함께 AI에게 붙여넣어 보세요.',
    beforeAfter: '지금: 매번 처음부터 다시 작성 → AI로: 빈칸만 채우는 재사용 템플릿',
    prompts: [
      '내가 {task}을(를) 할 때 자주 쓰는 {output}이야. 아래 예시들을 보고, 다음부터 빈칸만 채우면 되는 재사용 템플릿으로 정리해줘. (예시 붙여넣기)',
      '이 템플릿을 상황별(정중함 / 빠른 안내 / 거절) 3가지 톤 변형으로 만들어줘. 각 버전에 어떤 상황에 쓰면 좋은지도 한 줄로 적어줘.',
      '내가 {tool}에서 바로 쓸 수 있게, 이 템플릿을 복붙하기 좋은 형태로 정리해줘.'
    ]
  },
  automation: {
    key: 'automation',
    title: '반자동 워크플로우 설계',
    emoji: '⚙️',
    subtitle: '반복 구간을 흐름 단위로 줄이기',
    why: '당신의 병목은 단일 답변보다 “같은 흐름을 여러 번 반복하는 것”에 가깝습니다. 따라서 AI는 대화 상대라기보다, 반복 단계 사이를 줄여주는 보조 엔진으로 쓰는 편이 맞습니다.',
    experiment: '매주 2번 이상 반복되는 흐름 하나를 고르세요.\n입력 → 정리 → 전달 중 어디를 반자동화할 수 있는지 적고, 그중 한 단계만 먼저 줄여보세요.',
    toolStyle: '반자동화 / 워크플로우 보조',
    caution: '전체 자동화보다 한 단계만 줄이는 실험이 훨씬 빨리 성공합니다.',
    firstStep: '아래 첫 번째 프롬프트로 당신의 반복 흐름을 단계별로 적게 한 뒤, 가장 귀찮은 한 단계부터 줄여보세요.',
    beforeAfter: '지금: 매번 같은 순서를 손으로 반복 → AI로: 반복 단계 1개를 흐름에서 제거',
    prompts: [
      '나는 {task}을(를) 반복적으로 해. 이 일을 입력 → 정리 → 전달 단계로 쪼개고, 각 단계에서 AI가 대신할 수 있는 부분을 표로 정리해줘.',
      '위 단계 중 가장 시간이 많이 드는 한 단계를, 매번 같은 프롬프트만 붙여넣으면 끝나도록 “재사용 프롬프트”로 만들어줘.',
      '내가 {tool}을(를) 쓰는데, 이 흐름에서 복사·붙여넣기를 줄일 수 있는 현실적인 방법을 초보자도 할 수 있는 수준으로 알려줘.'
    ]
  },
  knowledge: {
    key: 'knowledge',
    title: '지식·메모 정리 보조',
    emoji: '🗂️',
    subtitle: '흩어진 정보가 다시 쓸 수 있는 자산이 되게',
    why: '자료와 아이디어는 많은데 다시 찾기 어렵다면, AI는 생산 도구보다 “정리 파트너”로 먼저 쓰는 것이 맞습니다. 정리된 맥락이 쌓이면 이후 자동화나 창작도 쉬워집니다.',
    experiment: '2주 동안, 메모 1개 혹은 자료 1개를 골라 AI에게 “핵심 요점 / 다음 행동 / 재사용 가능한 문장”으로 정리하게 해보세요.',
    toolStyle: '요약·구조화 보조',
    caution: '앱을 새로 만들기 전에, 이미 쌓인 자료를 활용 가능하게 만드는 편이 ROI가 큽니다.',
    firstStep: '정리가 안 된 메모나 자료 하나를 복사해서, 아래 첫 번째 프롬프트와 함께 붙여넣어 보세요.',
    beforeAfter: '지금: 어디 적어뒀는지 다시 찾기 → AI로: 핵심+다음 행동이 정리된 노트',
    prompts: [
      '아래는 {task} 과정에서 흩어져 쌓인 메모/자료야. 이걸 “핵심 요점 · 다음에 할 행동 · 재사용 가능한 문장”으로 나눠서 {output} 형태로 정리해줘. (메모 붙여넣기)',
      '이 내용을 나중에 다시 검색하기 쉽게, 핵심 키워드 5개와 한 줄 요약을 맨 위에 붙여줘.',
      '여기서 당장 행동으로 옮길 수 있는 것만 골라서, 우선순위 순으로 할 일 목록을 만들어줘.'
    ]
  },
  vibe: {
    key: 'vibe',
    title: '작은 도구·바이브 코딩 탐색',
    emoji: '🛠️',
    subtitle: '문제 하나를 위한 얇은 도구를 직접 만들어보기',
    why: '당신은 비교적 실험을 즐기고, 도구를 다듬는 데 거부감이 적습니다. 다만 바이브 코딩은 “아이디어 없음 상태”에서가 아니라, 이미 반복되는 문제를 분명히 알고 있을 때 가장 잘 맞습니다.',
    experiment: '2주 안에 “딱 한 문제”만 해결하는 작은 페이지나 봇 아이디어를 정하세요.\n예: 자주 쓰는 답변 생성기, 개인 리서치 정리기, 회의 요약 정리기.',
    toolStyle: '작은 앱 / 프로토타입',
    caution: '문제가 선명하지 않다면, 먼저 템플릿이나 반자동 흐름으로 문제를 더 뾰족하게 정의하세요.',
    firstStep: '아래 첫 번째 프롬프트로 “{task}을(를) 돕는 작은 도구” 한 개의 사양을 먼저 뽑아보세요.',
    beforeAfter: '지금: 매번 손으로 같은 결과물 생성 → AI로: 버튼 하나로 끝나는 나만의 작은 도구',
    prompts: [
      '나는 {task}을(를) 반복하는데, 이걸 도와주는 아주 작은 웹 도구를 만들고 싶어. 입력/출력이 뭐가 되어야 하는지 정하고, 한 화면짜리 도구 사양을 초보자용으로 정리해줘.',
      '위 사양대로, 설치 없이 브라우저에서 바로 열리는 단일 HTML 파일 코드를 만들어줘. 한국어 UI로, 복붙해서 바로 실행되게.',
      '이 도구에서 {output}을(를) 더 잘 뽑도록, 결과 품질을 높일 다음 개선 한 가지만 제안하고 그 부분 코드를 고쳐줘.'
    ]
  }
};

const profileDefinitions = [
  {
    key: 'starter',
    name: '초안 점화형',
    emoji: '🔥',
    summary: '복잡한 자동화보다, 시작을 쉽게 만드는 AI 보조에서 가장 빨리 체감이 오는 타입입니다. “무엇부터 하지?”라는 마찰을 줄이는 것이 첫 승리예요.'
  },
  {
    key: 'organizer',
    name: '정리 증폭형',
    emoji: '🧠',
    summary: '생산성의 핵심이 더 많이 만드는 것이 아니라, 흩어진 정보를 다시 쓸 수 있게 정리하는 데 있습니다. AI를 정리 파트너로 쓰면 효율이 빠르게 올라갑니다.'
  },
  {
    key: 'operator',
    name: '흐름 개선형',
    emoji: '🌊',
    summary: '당신의 병목은 아이디어 부족보다 반복 흐름의 피로에 가깝습니다. 한 번에 큰 자동화보다, 자주 반복되는 단계 하나를 줄이는 접근이 잘 맞습니다.'
  },
  {
    key: 'builder',
    name: '도구 실험형',
    emoji: '🚀',
    summary: '문제가 분명할 때 작은 도구를 직접 만들어보는 방식이 잘 맞습니다. 다만 바이브 코딩은 “재밌는 아이디어”보다 “명확한 반복 문제”를 붙잡을 때 빛납니다.'
  }
];

const state = {
  currentStep: 0,
  direction: 'forward',
  answers: {}
};

const elements = {
  landing: document.getElementById('landing-section'),
  questionSection: document.getElementById('question-section'),
  resultsSection: document.getElementById('results-section'),
  questionCard: document.getElementById('question-card'),
  stepLabel: document.getElementById('step-label'),
  progressFill: document.getElementById('progress-fill'),
  backBtn: document.getElementById('back-btn'),
  nextBtn: document.getElementById('next-btn'),
  resultsContent: document.getElementById('results-content'),
  startBtn: document.getElementById('start-btn'),
  saveExitBtn: document.getElementById('save-exit-btn'),
  savedNotice: document.getElementById('saved-notice'),
  resumeBtn: document.getElementById('resume-btn'),
  discardBtn: document.getElementById('discard-btn')
};

function init() {
  bindLandingEvents();
  const saved = loadProgress();
  if (saved) {
    elements.savedNotice.classList.add('visible');
  }
}

function bindLandingEvents() {
  elements.startBtn.addEventListener('click', startFresh);
  elements.resumeBtn.addEventListener('click', resumeSaved);
  elements.discardBtn.addEventListener('click', () => {
    clearProgress();
    elements.savedNotice.classList.remove('visible');
    startFresh();
  });
  elements.backBtn.addEventListener('click', goBack);
  elements.nextBtn.addEventListener('click', goNext);
  elements.saveExitBtn.addEventListener('click', saveAndExit);
}

/**
 * 분기 반영: 현재 답을 기준으로 실제 노출할 문항만 추린다.
 * 렌더링·진행·진행률 모두 이 목록을 기준으로 동작한다.
 */
function getVisibleQuestions(answers) {
  return questions.filter((q) => (typeof q.showIf === 'function' ? q.showIf(answers) : true));
}

/** chips 옵션이 함수(분기)면 평가해서 배열로 돌려준다. */
function resolveOptions(question, answers) {
  return typeof question.options === 'function' ? question.options(answers) : question.options;
}

function startFresh() {
  state.currentStep = 0;
  state.answers = {};
  state.direction = 'forward';
  clearProgress();
  showSection('question');
  renderQuestion();
}

function resumeSaved() {
  const saved = loadProgress();
  if (!saved) return;
  state.answers = saved.answers ?? {};
  state.direction = 'forward';
  // 저장된 인덱스가 분기 변화로 범위를 벗어날 수 있으니 가드.
  const visible = getVisibleQuestions(state.answers);
  state.currentStep = Math.min(saved.currentStep ?? 0, Math.max(0, visible.length - 1));
  showSection('question');
  renderQuestion();
}

function saveAndExit() {
  persistProgress();
  showSection('landing');
  elements.savedNotice.classList.add('visible');
}

function showSection(section) {
  elements.landing.classList.remove('active');
  elements.questionSection.classList.remove('active');
  elements.resultsSection.classList.remove('active');

  if (section === 'landing') elements.landing.classList.add('active');
  if (section === 'question') elements.questionSection.classList.add('active');
  if (section === 'results') elements.resultsSection.classList.add('active');

  window.scrollTo({ top: 0, behavior: 'smooth' });
}

function renderQuestion() {
  const visible = getVisibleQuestions(state.answers);
  if (state.currentStep > visible.length - 1) state.currentStep = visible.length - 1;
  const question = visible[state.currentStep];
  if (!question) return;

  elements.stepLabel.textContent = `STEP ${state.currentStep + 1} / ${visible.length}`;
  elements.progressFill.style.width = `${((state.currentStep + 1) / visible.length) * 100}%`;
  elements.backBtn.style.display = state.currentStep === 0 ? 'none' : '';

  const animationClass = state.direction === 'backward' ? 'animate-slide-left' : 'animate-slide-right';
  const answer = state.answers[question.id];

  let inputMarkup = '';
  if (question.type === 'chips') {
    const options = resolveOptions(question, state.answers);
    const isSelected = (value) =>
      question.multi ? Array.isArray(answer) && answer.includes(value) : answer === value;
    inputMarkup = `
      ${question.hint ? `<p class="chip-hint">${question.hint}</p>` : ''}
      <div class="chips-group ${question.multi ? 'chips-multi' : ''}">
        ${options
          .map(
            (option) => `
          <button class="chip-btn ${isSelected(option.value) ? 'selected' : ''}" data-option-value="${escapeAttr(option.value)}">
            ${option.label}
          </button>`
          )
          .join('')}
      </div>
      ${
        question.followUpText
          ? `<textarea
              class="question-textarea followup-textarea"
              data-textarea-id="${question.followUpText.id}"
              placeholder="${question.followUpText.placeholder ?? ''}"
            >${state.answers[question.followUpText.id] ?? ''}</textarea>`
          : ''
      }`;
  }

  if (question.type === 'scale') {
    inputMarkup = `
      <div class="scale-group">
        ${[1, 2, 3, 4, 5]
          .map(
            (n) => `
          <button class="scale-btn ${answer === n ? 'selected' : ''}" data-scale-value="${n}">${n}</button>`
          )
          .join('')}
      </div>
      <div class="scale-labels">
        <span>${question.labels?.[0] ?? ''}</span>
        <span>${question.labels?.[1] ?? ''}</span>
      </div>`;
  }

  if (question.type === 'textarea') {
    inputMarkup = `
      ${question.optional ? '<span class="optional-tag">선택 입력</span>' : ''}
      <textarea
        class="question-textarea"
        data-textarea-id="${question.id}"
        placeholder="${question.placeholder ?? ''}"
      >${answer ?? ''}</textarea>`;
  }

  elements.questionCard.innerHTML = `
    <div class="question-card-inner ${animationClass}">
      <div class="question-number">Question ${state.currentStep + 1}</div>
      <h2 class="question-text">${question.prompt}</h2>
      ${inputMarkup}
    </div>`;

  bindQuestionInputs(question);
  updateNextButtonState();
}

function bindQuestionInputs(question) {
  if (question.type === 'chips') {
    elements.questionCard.querySelectorAll('[data-option-value]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const value = btn.dataset.optionValue;
        if (question.multi) {
          // 멀티: 선택 토글. 배열로 보관.
          const current = Array.isArray(state.answers[question.id]) ? state.answers[question.id] : [];
          state.answers[question.id] = current.includes(value)
            ? current.filter((v) => v !== value)
            : [...current, value];
        } else {
          const prev = state.answers[question.id];
          state.answers[question.id] = value;
          // 분기 기준 답이 바뀌면, 그에 딸린 후속 답을 무효화해 엉뚱한 변수 잔존을 막는다.
          if (prev !== value) invalidateDownstream(question.id);
        }
        persistProgress();
        renderQuestion();
      });
    });

    if (question.followUpText) {
      const followBox = elements.questionCard.querySelector('.followup-textarea');
      followBox?.addEventListener('input', () => {
        state.answers[question.followUpText.id] = followBox.value.trim();
        persistProgress();
      });
    }
  }

  if (question.type === 'scale') {
    elements.questionCard.querySelectorAll('[data-scale-value]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.answers[question.id] = Number(btn.dataset.scaleValue);
        persistProgress();
        renderQuestion();
      });
    });
  }

  if (question.type === 'textarea') {
    const textarea = elements.questionCard.querySelector('textarea');
    textarea.addEventListener('input', () => {
      state.answers[question.id] = textarea.value.trim();
      persistProgress();
      updateNextButtonState();
    });
  }
}

/** 분기 기준 답이 바뀌면 그에 종속된 후속 답을 비운다. */
function invalidateDownstream(changedId) {
  if (changedId === 'role') {
    delete state.answers.taskFocus;
    delete state.answers.taskFocusText;
    delete state.answers.outputForm;
  }
}

function updateNextButtonState() {
  const visible = getVisibleQuestions(state.answers);
  const question = visible[state.currentStep];
  const answer = state.answers[question.id];
  const answered = isAnswered(question, answer);

  elements.nextBtn.disabled = !answered;
  elements.nextBtn.classList.toggle('dimmed', !answered);
  elements.nextBtn.textContent = state.currentStep === visible.length - 1 ? '결과 보기' : '다음';
}

function isAnswered(question, answer) {
  if (question.type === 'textarea') {
    if (question.optional) return true;
    return typeof answer === 'string' && answer.trim().length > 0;
  }
  if (question.type === 'scale') {
    return typeof answer === 'number';
  }
  if (question.multi) {
    return Array.isArray(answer) && answer.length > 0;
  }
  return typeof answer === 'string' && answer.length > 0;
}

function goBack() {
  if (state.currentStep === 0) return;
  state.currentStep -= 1;
  state.direction = 'backward';
  persistProgress();
  renderQuestion();
}

function goNext() {
  const visible = getVisibleQuestions(state.answers);
  const question = visible[state.currentStep];
  if (!isAnswered(question, state.answers[question.id])) return;

  if (state.currentStep === visible.length - 1) {
    persistProgress();
    renderResults();
    return;
  }

  state.currentStep += 1;
  state.direction = 'forward';
  persistProgress();
  renderQuestion();
}

/**
 * Recommendation scoring model:
 * - 노출된 문항만 가중 점수를 더한다(분기로 스킵된 문항은 미답 = 0 기여).
 * - 점수 정렬로 상위 3개 추천을 고른다.
 * - 텍스트 답은 점수에 쓰지 않고 요약/변수에만 사용해 로직을 설명 가능하게 유지.
 */
function calculateScores() {
  const totals = {
    chat: 0,
    templates: 0,
    automation: 0,
    knowledge: 0,
    communication: 0,
    vibe: 0
  };

  questions.forEach((question) => {
    const answer = state.answers[question.id];
    if (answer == null || answer === '') return;

    if (question.type === 'chips') {
      const options = resolveOptions(question, state.answers);
      const selected = question.multi ? (Array.isArray(answer) ? answer : []) : [answer];
      selected.forEach((value) => {
        const option = options.find((item) => item.value === value);
        if (option?.scores) mergeScores(totals, option.scores);
      });
    }

    if (question.type === 'scale' && typeof question.scores === 'function') {
      mergeScores(totals, question.scores(answer));
    }
  });

  return totals;
}

function mergeScores(base, incoming) {
  Object.entries(incoming).forEach(([key, value]) => {
    base[key] = (base[key] ?? 0) + value;
  });
}

/**
 * 응답자 맥락에서 프롬프트 변수({task}/{output}/{tool})를 뽑는다.
 * 칩 선택을 자연어 기본값으로 매핑하고, 직접 입력(textarea)이 있으면 그 값을 우선.
 * 어떤 경우에도 빈 변수가 없도록 폴백을 둔다.
 */
function resolveVars() {
  const a = state.answers;
  const taskText = compactText(a.taskFocusText);
  const task = taskText || taskLabelMap[a.taskFocus] || '내가 자주 반복하는 일';

  const output = outputLabelMap[a.outputForm] || '결과물';

  const tool = compactText(a.toolStack) || '지금 쓰는 도구';

  return { task, output, tool };
}

function fillTemplate(text, vars) {
  return text
    .replaceAll('{task}', vars.task)
    .replaceAll('{output}', vars.output)
    .replaceAll('{tool}', vars.tool);
}

function normalizeForDisplay(scores) {
  const keys = ['chat', 'templates', 'automation', 'knowledge', 'vibe'];
  const max = Math.max(...keys.map((key) => scores[key]), 1);
  return keys.map((key) => ({
    key,
    label:
      key === 'chat'
        ? '초안 보조'
        : key === 'templates'
          ? '템플릿화'
          : key === 'automation'
            ? '반자동화'
            : key === 'knowledge'
              ? '정리·요약'
              : '작은 도구 제작',
    percent: Math.max(8, Math.round((scores[key] / max) * 100)),
    raw: scores[key]
  }));
}

function pickProfile(scores) {
  const profileMap = {
    starter: scores.chat + scores.communication,
    organizer: scores.knowledge + scores.templates,
    operator: scores.automation + scores.communication,
    builder: scores.vibe + Math.floor(scores.automation / 2)
  };

  const winner = Object.entries(profileMap).sort((a, b) => b[1] - a[1])[0]?.[0] ?? 'starter';
  return profileDefinitions.find((item) => item.key === winner) ?? profileDefinitions[0];
}

function buildRecommendationList(scores) {
  const ranking = [
    ['chat', scores.chat + Math.floor(scores.communication / 2)],
    ['templates', scores.templates + Math.floor(scores.communication / 2)],
    ['automation', scores.automation],
    ['knowledge', scores.knowledge],
    ['vibe', scores.vibe]
  ]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 3)
    .map(([key], index) => ({ ...recommendationCatalog[key], rank: index + 1 }));

  if (ranking[0]?.key === 'vibe' && scores.chat + scores.templates + scores.knowledge > scores.vibe + 3) {
    ranking[0] = { ...recommendationCatalog.templates, rank: 1 };
  }

  return ranking.map((item, index) => ({ ...item, rank: index + 1 }));
}

function buildShareText(profile, recommendations, scores, vars) {
  const tools = compactText(state.answers.toolStack);
  const top = recommendations[0];
  const samplePrompt = top.prompts?.[0] ? fillTemplate(top.prompts[0], vars) : '';

  return [
    'AI 활용 나침반 결과',
    `- 프로필: ${profile.name}`,
    `- 우선 시작점: ${top.title}`,
    recommendations[1] || recommendations[2]
      ? `- 다음 시작점: ${[recommendations[1]?.title, recommendations[2]?.title].filter(Boolean).join(', ')}`
      : null,
    `- 강한 축: 초안보조 ${scores.chat} / 템플릿화 ${scores.templates} / 반자동화 ${scores.automation} / 정리 ${scores.knowledge} / 도구제작 ${scores.vibe}`,
    `- 내 일: ${vars.task} (결과물: ${vars.output})`,
    tools ? `- 자주 쓰는 도구: ${tools}` : null,
    samplePrompt ? `- 지금 써볼 프롬프트: ${samplePrompt}` : null,
    `- 2주 실험 추천: ${top.experiment.split('\n')[0]}`
  ]
    .filter(Boolean)
    .join('\n');
}

function compactText(value) {
  if (!value || typeof value !== 'string') return '';
  return value.replace(/\s+/g, ' ').trim();
}

function renderResults() {
  const scores = calculateScores();
  const profile = pickProfile(scores);
  const recommendations = buildRecommendationList(scores);
  const scoreBars = normalizeForDisplay(scores);
  const vars = resolveVars();
  const shareText = buildShareText(profile, recommendations, scores, vars);

  elements.resultsContent.innerHTML = `
    <header class="results-header">
      <span class="results-header-emoji">✨</span>
      <h2 class="results-title">당신의 AI 활용 방향이 보이기 시작했어요</h2>
      <p class="results-subtitle">완벽한 정답이 아니라, 가장 먼저 작은 성공을 만들 가능성이 높은 출발점을 골라봤어요.</p>
    </header>

    <article class="card">
      <div class="profile-badge">당신의 AI 활용 프로필</div>
      <div class="profile-name-row">
        <div class="profile-emoji-large">${profile.emoji}</div>
        <div class="profile-name">${profile.name}</div>
      </div>
      <div class="profile-summary">${profile.summary}</div>
    </article>

    <article class="card card-sm">
      <div class="score-card-title">어디에 먼저 AI를 붙이면 체감이 클까요?</div>
      ${scoreBars
        .map(
          (item) => `
        <div class="score-item">
          <div class="score-item-header">
            <span class="score-item-name">${item.label}</span>
            <span class="score-item-value">${item.raw}점</span>
          </div>
          <div class="score-bar-track">
            <div class="score-bar-fill" data-target-width="${item.percent}" style="width:0%; background:${barColor(item.key)}"></div>
          </div>
        </div>`
        )
        .join('')}
    </article>

    <h3 class="rec-section-heading">추천 시작점 TOP 3</h3>
    ${recommendations
      .map(
        (item) => `
      <article class="rec-card rank-${item.rank}">
        <span class="rec-rank-badge rank-${item.rank}">추천 ${item.rank}</span>
        <div class="rec-title-row">
          <span class="rec-profile-emoji">${item.emoji}</span>
          <div>
            <div class="rec-title">${item.title}</div>
            <div class="rec-subtitle">${item.subtitle}</div>
          </div>
        </div>
        <div class="rec-section">
          <div class="rec-section-label">왜 이게 맞는지</div>
          <div class="rec-section-body">${item.why}</div>
        </div>
        <div class="rec-section">
          <div class="rec-section-label">⏱️ 이렇게 바뀌어요</div>
          <div class="before-after">${escapeHtml(fillTemplate(item.beforeAfter, vars))}</div>
        </div>
        <div class="rec-section">
          <div class="rec-section-label">👉 지금 첫 한 걸음</div>
          <div class="rec-section-body">${escapeHtml(fillTemplate(item.firstStep, vars))}</div>
        </div>
        <div class="rec-section">
          <div class="rec-section-label">📋 그대로 복붙할 프롬프트</div>
          <div class="prompt-list">
            ${(item.prompts ?? [])
              .map((p, i) => {
                const filled = fillTemplate(p, vars);
                return `
              <div class="prompt-item">
                <div class="prompt-step">${i + 1}</div>
                <div class="prompt-body">
                  <pre class="prompt-text">${escapeHtml(filled)}</pre>
                  <button class="btn-prompt-copy" data-copy-text="${escapeAttr(filled)}">복사</button>
                </div>
              </div>`;
              })
              .join('')}
          </div>
        </div>
        <div class="rec-section">
          <div class="rec-section-label">🧪 2주 실험 과제</div>
          <div class="rec-section-body experiment">${item.experiment}</div>
        </div>
        <div class="rec-section mb-0">
          <div class="rec-section-label">추천 도구 스타일</div>
          <div class="tool-style-badge">${item.toolStyle}</div>
          <div class="rec-section-body mt-8">${item.caution}</div>
        </div>
      </article>`
      )
      .join('')}

    <article class="card">
      <div class="share-card-title">상담 요청용 요약</div>
      <pre id="share-text" class="share-pre">${escapeHtml(shareText)}</pre>
      <button id="copy-btn" class="btn btn-copy">결과 요약 복사하기</button>
      <div id="copy-success" class="copy-success"></div>
    </article>

    <article class="card cta-card">
      <span class="cta-emoji">🌱</span>
      <div class="cta-heading">이건 진단이 아니라, 첫 성공을 찾기 위한 출발선이에요.</div>
      <div class="cta-body">당신에게 필요한 건 거대한 자동화가 아닐 수도 있어요. 작은 초안, 작은 템플릿, 작은 반자동화 하나가 생각보다 큰 변화를 만듭니다.</div>
      <button id="restart-btn" class="btn-restart">다시 해보기</button>
    </article>`;

  requestAnimationFrame(() => {
    elements.resultsContent.querySelectorAll('.score-bar-fill[data-target-width]').forEach((bar) => {
      bar.style.width = bar.dataset.targetWidth + '%';
    });
  });

  elements.resultsContent.querySelectorAll('.btn-prompt-copy').forEach((btn) => {
    btn.addEventListener('click', async () => {
      try {
        await navigator.clipboard.writeText(btn.dataset.copyText);
        const original = btn.textContent;
        btn.textContent = '복사됨';
        btn.classList.add('copied');
        setTimeout(() => {
          btn.textContent = original;
          btn.classList.remove('copied');
        }, 1500);
      } catch {
        btn.textContent = '길게 눌러 복사';
      }
    });
  });

  elements.resultsContent.querySelector('#copy-btn').addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(shareText);
      elements.resultsContent.querySelector('#copy-success').textContent = '복사했어요. 상담 받을 때 그대로 붙여넣어도 좋아요.';
    } catch {
      elements.resultsContent.querySelector('#copy-success').textContent = '복사 권한이 막혀 있으면 텍스트를 길게 눌러 직접 복사해 주세요.';
    }
  });

  elements.resultsContent.querySelector('#restart-btn').addEventListener('click', () => {
    clearProgress();
    startFresh();
  });

  clearProgress();
  showSection('results');
}

function barColor(key) {
  if (key === 'chat') return 'linear-gradient(90deg, #e8692a, #f0893a)';
  if (key === 'templates') return 'linear-gradient(90deg, #c0395c, #df6b84)';
  if (key === 'automation') return 'linear-gradient(90deg, #5c6bc0, #7f8ae5)';
  if (key === 'knowledge') return 'linear-gradient(90deg, #3a9d8f, #70c3b6)';
  return 'linear-gradient(90deg, #7b56c5, #a57cf2)';
}

function persistProgress() {
  localStorage.setItem(
    STORAGE_KEY,
    JSON.stringify({
      currentStep: state.currentStep,
      answers: state.answers
    })
  );
}

function loadProgress() {
  try {
    return JSON.parse(localStorage.getItem(STORAGE_KEY));
  } catch {
    return null;
  }
}

function clearProgress() {
  localStorage.removeItem(STORAGE_KEY);
}

function escapeAttr(value) {
  return String(value).replace(/&/g, '&amp;').replace(/"/g, '&quot;');
}

function escapeHtml(value) {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

init();
