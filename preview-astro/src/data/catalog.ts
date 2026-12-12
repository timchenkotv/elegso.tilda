import decisions from './published-practice.json';
import publications from '../../../content/publications/leasing.json';
import originals from '../../../content/site-pages.json';
import { balanceTitle, balanceUrl, hub, pathFor, penaltyTitle, penaltyUrl, topics, type Topic } from './practice';
export const cases = decisions;
export const leasingCases = cases.filter((c) => /лизинг|leasing/i.test(c.category + ' ' + c.title));
export const articles = publications;
export const casesUrl = hub + 'praktika/';
export const libraryUrl = hub + 'materialy/';
export const caseUrl = (slug: string) => '/cases/' + slug + '/';
export const articleUrl = (slug: string) => '/articles/' + slug + '/';
const source = originals.pages.find((p) => p.slug === 'leasing_lawyer')!;
export const prices = source.records
  .find((r) => r.id === 'rec1215059426')!
  .items.map(({ fields }) => ({
    title: fields[0].text,
    text: fields[1].text,
    cost: fields[2].text.replace('8500 руб.', '8 500 ₽'),
  }));
export function matchesFor(topic: Topic) {
  return leasingCases
    .map((c) => ({
      c,
      rank: topic.terms.reduce(
        (score, term) =>
          score + Number((c.category + ' ' + c.title + ' ' + c.excerpt).toLowerCase().includes(term)),
        0,
      ),
    }))
    .filter((row) => row.rank > 0)
    .sort((a, b) => b.rank - a.rank)
    .slice(0, 3)
    .map((row) => row.c);
}
export const otherPractices = [
  [
    'Арбитражные споры',
    'Экономические споры между компаниями, работа с требованиями и доказательствами.',
    '/arbitration_lawyer/',
    'scale',
  ],
  ['Банкротство', 'Сопровождение компаний и кредиторов, защита руководителей.', '/bankruptcy/', 'briefcase'],
  ['Имущественные споры', 'Право собственности, возврат и сохранение имущества.', '/property_law/', 'layers'],
  [
    'Международные споры',
    'Споры по внешнеэкономическим сделкам и исполнение судебных решений.',
    '/international_disputes/',
    'globe',
  ],
  ['Подбор персонала', 'Подбор юристов и руководителей для бизнеса.', '/recruitment/', 'team'],
] as const;
export const searchPages = [
  { label: 'Юрист по лизингу', url: hub, scope: 'Практика', hint: 'лизинговые споры главная' },
  ...topics.map((t) => ({ label: t.question, url: pathFor(t), scope: t.menu, hint: t.intro })),
  { label: balanceTitle, url: balanceUrl, scope: 'Инструмент', hint: 'расчёт после расторжения платежи аванс DL ДЛ' },
  { label: penaltyTitle, url: penaltyUrl, scope: 'Инструмент', hint: 'пени проценты просрочка начисления оплаты ставки печать контррасчёт несоразмерность снижение неустойки' },
  { label: 'Стоимость услуг', url: hub + 'stoimost/', scope: 'Консультация', hint: 'цена сколько тариф' },
  {
    label: 'Команда · Тимченко Тимур Васильевич',
    url: '/team/',
    scope: 'Компания',
    hint: 'руководитель фото юрист',
  },
  { label: 'Контакты ЭЛЕГСО', url: '/contacts/', scope: 'Компания', hint: 'телефон адрес почта связаться' },
  {
    label: 'Другие практики',
    url: '/practices/',
    scope: 'Компания',
    hint: 'банкротство арбитраж подбор персонала',
  },
  { label: 'Успешный опыт', url: casesUrl, scope: 'Судебная практика', hint: 'дела суд' },
  ...articles.map((a) => ({ label: a.title, url: articleUrl(a.slug), scope: 'Разбор', hint: a.category })),
  ...cases.map((c) => ({
    label: c.title,
    url: caseUrl(c.slug),
    scope: c.case_number || 'Дело',
    hint: c.category,
  })),
];
