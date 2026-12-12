import original from '../../../content/site-pages.json';
import director from '../assets/studio/director.webp';
import vakhrusheva from '../assets/team/vakhrusheva.webp';
import deev from '../assets/team/deev.webp';
import adamyan from '../assets/team/adamyan.webp';
import natsik from '../assets/team/natsik.webp';
import prisyagina from '../assets/team/prisyagina.webp';

export const homeSource = original.pages.find(p => p.slug === 'home')!;
export const missionSource = original.pages.find(p => p.slug === 'mission')!;
export const missionSections = missionSource.records.filter(r=>r.type==='677').map(r=>({
  id:r.id, title:r.title, text:r.fields.find(f=>f.kind==='body')!.text,
}));
export const companyMission = missionSections.find(s=>s.title==='Наша миссия')!;
export const companyGoal = missionSections.find(s=>s.title==='Глобальная цель компании')!;
const teamSource = original.pages.find(p=>p.slug==='our_team')!;
const founder = teamSource.records[0].items[0].fields;

interface TeamMember {
  id: string;
  name: string;
  role: string;
  email: string;
  extension: string;
  department: string;
  photo: ImageMetadata;
  intro: string;
  education?: string[];
  training?: string[];
  joined?: { date: string; label: string };
  work?: { icon: string; title: string; text: string }[];
  bio?: string;
}

export const members: TeamMember[] = [
  {
    id: 'timchenko', name: founder[0].text, role: 'Генеральный директор', photo: director,
    email: 'timchenko.t.v@elegso.ru', extension: '202', department: 'directorate',
    intro: 'Основатель ЭЛЕГСО, эксперт по экономическим спорам, ментор и наставник юристов. Вместе с командой разрабатывает стратегию защиты бизнеса и лично участвует в судебных заседаниях.',
    education: ['Российская академия народного хозяйства и государственной службы при Президенте Российской Федерации. Бакалавриат по направлению «Государственное и муниципальное управление», профиль «Эффективное государственное управление», 2021 год.'],
    training: ['Школа CBS MBA, программа «Управление финансами», 2016 год.'],
    bio: founder[2].html,
    work: [
      { icon: 'target', title: 'Стратегия дела', text: 'Определяет задачу клиента и помогает выбрать обоснованный способ защиты.' },
      { icon: 'calc', title: 'Экономика спора', text: 'Сопоставляет требования сторон, расчёты, платежи и доказательства.' },
      { icon: 'scale', title: 'Судебная работа', text: 'Готовит правовую позицию с командой и ведёт сложные экономические споры.' },
    ],
  },
  {
    id: 'vakhrusheva', name: 'Вахрушева Мария Сергеевна', role: 'Руководитель отдела маркетинга', photo: vakhrusheva,
    email: 'vakhrusheva.m.s@elegso.ru', extension: '210', department: 'marketing',
    intro: 'Отвечает за то, как ЭЛЕГСО рассказывает о своей работе. Вместе с юристами готовит материалы об услугах и судебной практике, чтобы предприниматель мог узнать свою ситуацию и найти нужного специалиста.',
  },
  {
    id: 'deev', name: 'Деев Святослав Игоревич', role: 'Руководитель отдела управления персоналом', photo: deev,
    email: 'deev.s.i@elegso.ru', extension: '205', department: 'hr',
    intro: 'Подбирает юристов и помощников под задачи практики. Организует их адаптацию и помогает руководителям выстроить работу внутри отделов.',
    education: ['Московский гуманитарно-экономический институт, юридический факультет. Специалитет, гражданское право, 2012 год.'],
    training: ['АПИ «Воробьёвы горы». Кадровое дело и проверки трудовой инспекции, 2017 год.'],
  },
  {
    id: 'adamyan', name: 'Адамян Армине Арменовна', role: 'Руководитель службы координации и аналитики', photo: adamyan,
    email: 'adamyan.a.a@elegso.ru', extension: '206', department: 'coordination',
    intro: 'На первой консультации выясняет, что произошло и чего хочет добиться клиент. Как юрист-аналитик лично разбирает материалы дела, восстанавливает ход событий и сверяет требования сторон с документами и платежами. Вместе с командой готовит коммерческое предложение. По ходу дела сообщает клиенту, что уже сделано, чем закончилось заседание и какие шаги команда предлагает дальше.',
    education: ['Российская академия народного хозяйства и государственной службы при Президенте Российской Федерации, Институт государственной службы и управления. Юриспруденция, международно-правовой профиль, 2022 год.'],
  },
  {
    id: 'natsik', name: 'Нацик Игнат Юрьевич', role: 'Руководитель отдела правовой стратегии и разработки', photo: natsik,
    email: 'natsik.i.y@elegso.ru', extension: '204', department: 'legal_strategy',
    intro: 'Вместе с юристами разбирает обстоятельства спора, проверяет доказательства и судебную практику. Отвечает за подготовку правовой позиции и аргументов в защиту клиента.',
    education: ['Государственный академический университет гуманитарных наук, юридический факультет. Бакалавриат по направлению «Юриспруденция», гражданское право, 2015 год.'],
    training: ['Национальный исследовательский Нижегородский государственный университет им. Н. И. Лобачевского. Профессиональная переподготовка по единой программе подготовки арбитражных управляющих, антикризисное управление.'],
  },
  {
    id: 'prisyagina', name: 'Присягина Юлия Николаевна', role: 'Руководитель отдела судебного процессинга', photo: prisyagina,
    email: 'prisyagina.y.n@elegso.ru', extension: '203', department: 'litigation',
    intro: 'Руководит подготовкой к заседаниям и защищает интересы клиентов в суде. Вместе с юристами и помощниками проверяет документы перед подачей, следит за ходом дела и за тем, чтобы команда вовремя исполнила поручения суда.',
    education: ['Мордовский государственный университет им. Н. П. Огарёва, Саранск. Квалификация «Юрист» по специальности «Юриспруденция», 2011 год.'],
    joined: { date: '2026-04-29', label: '29 апреля 2026 года' },
  },
];
