const root = '/nalogovye-spory/';

function entry(path: string, label: string, hint: string) {
  return { url: root + path, label, hint };
}

export const taxLinks = {
  practice: entry('', 'Налоговые споры', 'налоговый юрист для бизнеса в арбитражном суде спор с ФНС защита компании и ИП консультация'),
  vat: entry('nds/', 'Требования и доначисления НДС', 'налоговое требование по НДС ФНС проверка декларации НДС вычеты доначислили оспорить НДС'),
  request: entry('nds/trebovanie/', 'Ответ на требование по НДС', 'требования ФНС ИФНС пояснения пояснений по декларации НДС камеральная проверка расхождения документы срок ответить'),
  deduction: entry('nds/vychet/', 'Отказ в вычете НДС', 'сняли вычеты НДС разрыв по НДС в цепочке контрагентов поставщик отказали в вычете из-за контрагента'),
  assessment: entry('nds/donachislenie/', 'Доначисление НДС', 'доначислили НДС как обжаловать доначисления налоговой оспорить налог в суде пени штраф доплата'),
  refund: entry('nds/vozmeshchenie/', 'Отказ в возмещении НДС', 'отказали в возмещении НДС возврат из бюджета оспорить решение налоговой'),
  act: entry('vozrazheniya-na-akt/', 'Возражения на акт проверки', 'акт камеральной выездной налоговой проверки НДС подать возражение срок'),
  court: entry('obzhalovanie-resheniya-ifns/', 'Обжалование решения ИФНС', 'как оспорить решение налоговой инспекции ФНС подать в суд жалоба в УФНС апелляционная жалоба в арбитражном суде НДС'),
  collection: entry('vzyskanie/', 'Взыскание налогов', 'как оспорить взыскание ФНС требование об уплате задолженности ЕНС списали деньги со счёта обеспечительные меры'),
};

export type TaxTopic = keyof typeof taxLinks;
export const taxTopics = Object.keys(taxLinks) as TaxTopic[];
export const taxPractice = {
  ...taxLinks.practice, icon: 'percent',
  description: 'Ответить на требование по НДС, защитить вычеты и оспорить решение ИФНС в арбитражном суде.',
  children: taxTopics.filter(key => key !== 'practice').map(key => taxLinks[key]),
};
