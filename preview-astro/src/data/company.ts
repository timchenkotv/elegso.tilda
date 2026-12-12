import original from '../../../content/site-pages.json';
import director from '../assets/studio/director.webp';

export const homeSource = original.pages.find(p => p.slug === 'home')!;
export const missionSource = original.pages.find(p => p.slug === 'mission')!;
export const missionSections = missionSource.records.filter(r=>r.type==='677').map(r=>({
  id:r.id, title:r.title, text:r.fields.find(f=>f.kind==='body')!.text,
}));
export const companyMission = missionSections.find(s=>s.title==='Наша миссия')!;
export const companyGoal = missionSections.find(s=>s.title==='Глобальная цель компании')!;
const teamSource = original.pages.find(p=>p.slug==='our_team')!;
const founder = teamSource.records[0].items[0].fields;
export const members = [{
  id:'timchenko', name:founder[0].text, role:'Руководитель юридической группы', photo:director,
  intro:'Основатель ЭЛЕГСО, эксперт по экономическим спорам, ментор и наставник юристов. Разрабатывает стратегию защиты бизнеса и лично участвует в судебных заседаниях.',
  bio:founder[2].html,
  work:[
    {icon:'target',title:'Стратегия дела',text:'Определяет задачу клиента и помогает выбрать обоснованный способ защиты.'},
    {icon:'calc',title:'Экономика спора',text:'Сопоставляет требования сторон, расчёты, платежи и доказательства.'},
    {icon:'scale',title:'Судебная работа',text:'Готовит правовую позицию с командой и ведёт сложные экономические споры.'},
  ],
}];
