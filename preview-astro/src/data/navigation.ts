import { balanceTitle, balanceUrl, hub, siteHref, penaltyTitle, penaltyUrl, topics } from './practice';
import legal from './published-documents.json';
import { taxLinks, taxPractice } from './tax-links';

export interface SiteLink { url: string; label: string; hint?: string }
export interface Practice extends SiteLink {
  icon: string;
  description: string;
  children: SiteLink[];
}
const link = (url: string, label: string): SiteLink => ({url, label});
export const homePage = link('/', 'ЭЛЕГСО');
export const practicesPage = link('/practices/', 'Практики');
export const leasingPage = link(hub, 'Юрист по лизингу');
export const companyPage = link('/about/', 'О компании');
export const teamPage = link('/team/', 'Команда');
export const technologyPage = link('/legal-technology/', 'Юридическая технология');
export const researchPage = link('/legal-technology/research/', 'Качество юридической работы');
export const missionPage = link('/mission/', 'Миссия и принципы');
export const caseIndex = link('/cases/', 'Успешный опыт');
export const articleIndex = link('/articles/', 'Публикации');
export const documentIndex = link('/documents/', 'Правовые документы');

export const practices: Practice[] = [
  {...leasingPage, icon:'layers', description:'Изъятие предмета лизинга, изменение договора, сальдо и неустойка.', children:[]},
  {...link('/arbitration_lawyer/', 'Арбитражные споры'), icon:'scale', description:'Взыскать долг, ответить на иск, обжаловать решение или судебный приказ.', children:[
    link('/representation_in_the_arbitration_court/', 'Представительство в суде'), link('/collect_the_debt/', 'Взыскание задолженности'),
    link('/appeal_of_judicial_acts/', 'Обжалование судебных актов'), link('/cancellation_of_the_court_order/', 'Отмена судебного приказа'),
    link('/judicial_protection/', 'Судебная защита'), link('/trial_lawyer/', 'Юрист в арбитражный суд'),
  ]},
  taxPractice,
  {...link('/contract_drafting_service/', 'Договорная работа'), icon:'file', description:'Составить договор, проверить условия сделки или прекратить обязательства.', children:[
    link('/drafting_an_agreement/', 'Составление договора'), link('/termination_and_restoration_of_contracts/', 'Расторжение и восстановление договоров'),
  ]},
  {...link('/property_law/', 'Имущественные споры'), icon:'shield', description:'Защитить имущество, оспорить задолженность или взыскать ущерб после ДТП.', children:[
    link('/accident_lawyer/', 'Юрист по ДТП'),
  ]},
  {...link('/bankruptcy/', 'Банкротство'), icon:'briefcase', description:'Защитить компанию, гражданина, кредитора или руководителя в деле о банкротстве.', children:[
    link('/corporate_bankruptcy/', 'Банкротство организаций'), link('/personal_bankruptcy/', 'Банкротство граждан'),
    link('/creditor_representation_in_bankruptcy/', 'Защита кредиторов'), link('/subsidiary_liability/', 'Субсидиарная ответственность'),
    link('/challenging_bankruptcy_transactions/', 'Оспаривание сделок'),
  ]},
  {...link('/international_disputes/', 'Международные споры'), icon:'globe', description:'Вернуть долг из-за рубежа, проверить международный контракт или исполнить решение в России.', children:[
    link('/cross_border_debt_recovery/', 'Трансграничное взыскание'), link('/international_contracts/', 'Международные договоры'),
    link('/international_contract_disputes/', 'Споры по контрактам'), link('/recognition_and_enforcement_of_foreign_judgments/', 'Иностранные судебные решения'),
    link('/recognition_and_enforcement_of_arbitral_awards/', 'Иностранные арбитражные решения'),
  ]},
  {...link('/recruitment/', 'Подбор персонала'), icon:'team', description:'Найти юриста, руководителя или специалиста под задачи компании.', children:[
    link('/recruitment/legal/', 'Юристы'), link('/recruitment/head-of-legal/', 'Руководители юридических отделов'),
    link('/recruitment/it/', 'ИТ-специалисты'), link('/recruitment/finance/', 'Финансы и бухгалтерия'), link('/recruitment/engineering/', 'Инженеры'),
    link('/recruitment/management/', 'Руководители'), link('/recruitment/sales/', 'Продажи и маркетинг'), link('/recruitment/office/', 'Офис и HR'),
    link('/recruitment/frontline/', 'Линейный персонал'),
  ]},
];

// Routine transaction work has its own process. Disputed contract termination can reach court.
const nonCourtServices = new Set([
  '/contract_drafting_service/', '/drafting_an_agreement/', '/international_contracts/',
  hub + 'pereustupka/', hub + 'izmenenie-grafika/',
]);

export function isCourtService(url: string) {
  const route = siteHref(url);
  const practice = practiceFor(route);
  return !!practice && practice.url !== '/recruitment/' && !nonCourtServices.has(route);
}

export function practiceFor(url: string) {
  return practices.find(p => p.url === url || p.children.some(c => c.url === url)) ||
    (url.startsWith(hub) || url === balanceUrl || url.startsWith('/calc_nst/') || topics.some(t => t.old === url) ? practices[0] : undefined);
}

export function pageTrail(url: string, label: string, parent?: SiteLink): SiteLink[] {
  if (url === '/') return [homePage];
  const last = link(url, label);
  const practice = practiceFor(url);
  if (practice) {
    const trail = [homePage, practicesPage];
    if (url === practice.url) return [...trail, practice];
    trail.push(practice);
    if (url.startsWith(taxLinks.vat.url) && url !== taxLinks.vat.url) trail.push(taxLinks.vat);
    if (url === '/calc_nst/instruction/') trail.push(link(penaltyUrl, penaltyTitle));
    if (url === balanceUrl) last.label = balanceTitle;
    if (url === penaltyUrl || url === '/calc_nst/') last.label = penaltyTitle;
    return [...trail, last];
  }
  if (url === researchPage.url) return [homePage, companyPage, technologyPage, last];
  if ([teamPage.url, '/our_team/', missionPage.url, technologyPage.url].includes(url)) return [homePage, companyPage, last];
  if (parent && (url.startsWith('/articles/') || url.startsWith('/cases/')) && parent.url !== url)
    return [...pageTrail(parent.url, parent.label), last];
  if (url.startsWith('/cases/') && url !== caseIndex.url) return [homePage, caseIndex, last];
  if (url.startsWith('/articles/') && url !== articleIndex.url) return [homePage, articleIndex, last];
  const doc = legal.find(d => '/' + d.route + '/' === url);
  if (doc && url !== documentIndex.url) {
    const trail = [homePage, documentIndex];
    const [family, type, edition] = doc.route.split('/');
    const root = legal.find(d => d.route === family);
    if (type && root) {
      const rootUrl = siteHref('/' + family + '/');
      trail.push(link(rootUrl,legal.find(d=>'/'+d.route+'/'===rootUrl)?.title || root.title));
    }
    if (type === 'versions') trail.push(link('/' + family + '/history/', 'История редакций'));
    last.label = edition || doc.title;
    return [...trail, last];
  }
  if (parent && parent.url !== url) return [...pageTrail(parent.url, parent.label), last];
  return [homePage, last];
}
