function partyFields(label, nameKey, detailsKey, placeholder) {
  return `<div class="elegso-lease-party">
      <label class="elegso-lease-field">
        <span>${label}</span>
        <input data-field="${nameKey}" type="text" placeholder="${placeholder}" autocomplete="organization">
      </label>
      <label class="elegso-lease-field">
        <span>Реквизиты для печати</span>
        <textarea data-field="${detailsKey}" placeholder="ИНН, КПП, ОГРН, адрес, банковские реквизиты"></textarea>
      </label>
    </div>`;
}

function dateField(label, key, title) {
  return `<div class="elegso-lease-field" title="${title}"><label for="elegso-${key}">${label}</label><div class="elegso-lease-date-control"><input id="elegso-${key}" data-field="${key}" type="text" inputmode="numeric" autocomplete="off" maxlength="10" placeholder="дд.мм.гггг" aria-describedby="elegso-${key}-hint"><input data-date-picker="${key}" type="date" lang="ru-RU" aria-label="Выбрать дату: ${label}" title="Выбрать дату в календаре"></div><small class="elegso-lease-date-hint" id="elegso-${key}-hint">Введите дд.мм.гггг или выберите в календаре</small></div>`;
}

function numberField(label, key, unit, title) {
  return `<label class="elegso-lease-field" title="${title}"><span>${label}</span><span class="elegso-lease-input-unit"><input data-field="${key}" type="number" min="0" step="1"><em class="elegso-lease-unit">${unit}</em></span></label>`;
}

function moneyField(label, key, title) {
  return `<label class="elegso-lease-field" title="${title}"><span>${label}</span><span class="elegso-lease-input-unit"><input data-field="${key}" type="text" inputmode="decimal" autocomplete="off" value="0,00"><em class="elegso-lease-unit">руб.</em></span></label>`;
}

function resultLine(label, key, title, tone, initial = '0,00 руб.') {
  return `<div class="elegso-lease-result${tone ? ` is-${tone}` : ''}" title="${title}"><span>${label}</span><strong data-result="${key}">${initial}</strong></div>`;
}

export function renderLeaseBalanceForm() {
  return `
    <section class="elegso-lease-app" aria-label="Сальдо встречных обязательств">
      <div class="elegso-lease-grid">
        <section class="elegso-lease-card is-wide">
          <h3>1. Срок и платежи договора</h3>
          <div class="elegso-lease-contract-layout">
            <div class="elegso-lease-period-block">
              <div class="elegso-lease-period-fields">
                ${dateField('Дата начала договора', 'leaseStartDate', 'По общему правилу статьи 191 ГК РФ этот день не включается в течение срока')}
                ${dateField('Дата окончания договора', 'leaseEndDate', 'Конечный день включается в расчёт срока')}
                ${numberField('Срок договора', 'leaseTermDays', 'дн.', 'При изменении срока дата окончания пересчитывается автоматически')}
              </div>
              <label class="elegso-lease-field is-day-counting" title="Отметьте только тогда, когда договор или правила лизинга прямо включают день начала в срок">
                <span class="elegso-lease-checkbox">
                  <input data-field="dayCountingMode" type="checkbox" value="inclusive">
                  <strong>Включать день начала</strong>
                </span>
                <small data-day-counting-note>Общий порядок: по статье 191 ГК РФ течение срока начинается на следующий день после даты начала. Начальный день не учитывается, конечный учитывается; 01.01–02.01 = 1 день.</small>
              </label>
            </div>
            <div class="elegso-lease-payment-fields">
              ${moneyField('Авансовый платёж', 'advanceAmount', 'А — сумма аванса по договору лизинга')}
              ${moneyField('Платежи с авансом', 'leasePaymentsTotal', 'Сумма платежей с авансом, без отдельной выкупной стоимости')}
              ${moneyField('Платежи без аванса', 'leasePaymentsWithoutAdvance', 'Сумма платежей за вычетом авансового платежа')}
              ${moneyField('Выкупная стоимость', 'buyoutValue', 'Выкупная стоимость предмета по договору')}
            </div>
          </div>
          <div class="elegso-lease-results">
            ${resultLine('P — общий размер платежей', 'allPaymentsP', 'P = платежи с авансом + выкупная стоимость')}
            ${resultLine('P − A', 'paymentsTotalWithoutAdvanceAndWithBuyout', '(P − A) = платежи без аванса + выкупная стоимость')}
          </div>
        </section>

        <section class="elegso-lease-card">
          <h3>2. Размер предоставленного финансирования</h3>
          <div class="elegso-lease-fields">
            ${moneyField('Закупочная цена предмета', 'purchasePrice', 'Стоимость приобретения предмета лизингодателем')}
            ${moneyField('КАСКО при приобретении', 'acquisitionCasco', 'Доказанные страховые расходы при приобретении')}
            ${moneyField('Иные расходы приобретения', 'acquisitionOther', 'Доставка, ремонт, передача и другие расходы приобретения')}
          </div>
          <div class="elegso-lease-results">
            ${resultLine('Расходы приобретения', 'acquisitionExpenses', 'Рпр = КАСКО + иные расходы')}
            ${resultLine('Ф — размер финансирования', 'financingAmount', 'Ф = закупочная цена + расходы приобретения − аванс', 'good')}
          </div>
        </section>

        <section class="elegso-lease-card">
          <h3>3. Плата за финансирование</h3>
          <div class="elegso-lease-formula">ПФ = ((P − A) − Ф) / (Ф × C/дн) × 365 × 100</div>
          <div class="elegso-lease-results is-dense">
            ${resultLine('Срок договора', 'leaseTermDays', 'Количество календарных дней договора', '', '0 дн.')}
            ${resultLine('Проценты всего', 'financingInterestTotal', '(P − A) − Ф')}
            ${resultLine('Годовая ставка', 'annualRate', 'Расчётная плата за финансирование по формуле Пленума №17', 'good', '0,00 %')}
            ${resultLine('Проценты в день', 'dailyInterestAmount', 'Плата за финансирование за весь срок / срок договора')}
          </div>
        </section>

        <section class="elegso-lease-card">
          <h3>4. Фактическое пользование финансированием</h3>
          <div class="elegso-lease-fields">
            ${dateField('Дата реализации / оценки предмета', 'realizationDate', 'Дата продажи, возврата, изъятия или доказанной оценки предмета')}
            ${moneyField('Сумма реализации предмета', 'realizationValue', 'Цена продажи либо доказанная оценочная стоимость')}
          </div>
          <div class="elegso-lease-results">
            ${resultLine('Срок пользования финансированием', 'financingUseDays', 'По общему правилу — со дня, следующего за датой начала, по дату возврата финансирования включительно', '', '0 дн.')}
            ${resultLine('Проценты за фактический срок', 'financingInterestForUse', 'Проценты в день × фактический срок')}
          </div>
        </section>

        <section class="elegso-lease-card">
          <h3>5. Убытки и расходы при расторжении</h3>
          <div class="elegso-lease-fields">
            ${moneyField('Убытки / неустойка', 'penaltyLosses', 'Санкции и доказанные убытки лизингодателя')}
            ${moneyField('КАСКО после расторжения', 'additionalCasco', 'Дополнительные страховые расходы')}
            ${moneyField('Расходы на изъятие', 'seizureExpenses', 'Демонтаж, возврат, транспортировка, изъятие')}
            ${moneyField('Расходы на хранение', 'storageExpenses', 'Хранение предмета после возврата или изъятия')}
            ${moneyField('Иные расходы', 'otherTerminationExpenses', 'Ремонт, реализация и иные доказанные расходы')}
          </div>
          <div class="elegso-lease-results">
            ${resultLine('Итого убытки и расходы', 'terminationLosses', 'Сумма всех расходов при расторжении', 'warn')}
          </div>
        </section>

        <section class="elegso-lease-card is-summary">
          <h3>6. Предоставления сторон и итоговое сальдо</h3>
          <div class="elegso-lease-summary">
            <div class="elegso-lease-summary-left">
              <div class="elegso-lease-fields">
                ${moneyField('Выплаты без аванса', 'paidWithoutAdvance', 'Фактические выплаты лизингополучателя без авансового платежа')}
              </div>
              <div class="elegso-lease-results">
                ${resultLine('Предоставление лизингополучателя', 'lesseePerformance', 'Выплаты без аванса + стоимость реализации предмета')}
                ${resultLine('Предоставление лизингодателя', 'lessorPerformance', 'Финансирование + проценты за фактический срок + убытки')}
              </div>
            </div>
            <div class="elegso-lease-final is-zero" data-final>
              <span>Сальдо встречных обязательств</span>
              <strong data-final-value>0,00 руб.</strong>
              <p data-final-text>Сальдо равно нулю: завершающая обязанность сторон не определяется.</p>
            </div>
          </div>
          <div class="elegso-lease-consult">
            <p>Результат стоит сверить с договором, платежами и документами по возврату предмета.</p>
            <div><a href="tel:+74958221920">Обсудить расчёт с юристом <span aria-hidden="true">→</span></a><a href="mailto:mail@elegso.ru">Написать юристу</a></div>
          </div>
        </section>

        <section class="elegso-lease-card is-wide is-collapsible is-collapsed" data-participants-card>
          <div class="elegso-lease-card-heading">
            <h3>Участники расчёта и договор</h3>
            <button class="elegso-lease-collapse-btn" type="button" data-action="toggle-participants" aria-expanded="false" aria-controls="elegso-lease-participants-content">
              <span data-collapse-label>Развернуть</span>
              <span class="elegso-lease-collapse-icon" aria-hidden="true"></span>
            </button>
          </div>
          <div class="elegso-lease-collapsible-content" id="elegso-lease-participants-content" data-participants-content hidden>
            <p class="elegso-lease-card-intro">Эти сведения не влияют на формулу, но попадут в печатный документ. Поля можно оставить пустыми.</p>
            <div class="elegso-lease-contract-fields">
              <label class="elegso-lease-field" title="Номер договора лизинга">
                <span>Договор лизинга №</span>
                <input data-field="leaseContractNumber" type="text" placeholder="Например: Л-001/2025" autocomplete="off">
              </label>
              <label class="elegso-lease-field" title="Наименование предмета лизинга">
                <span>Предмет лизинга</span>
                <input data-field="leaseSubject" type="text" placeholder="Например: автомобиль, оборудование" autocomplete="off">
              </label>
            </div>
            <div class="elegso-lease-fields is-parties">
              ${partyFields('Лизингодатель', 'lessorName', 'lessorDetails', 'Наименование организации или ФИО')}
              ${partyFields('Лизингополучатель', 'lesseeName', 'lesseeDetails', 'Наименование организации или ФИО')}
              ${partyFields('Поставщик', 'supplierName', 'supplierDetails', 'Если известен')}
              ${partyFields('Конечный покупатель', 'finalBuyerName', 'finalBuyerDetails', 'Если известен')}
            </div>
          </div>
        </section>
      </div>

      <details class="elegso-lease-actions">
        <summary>Сохранение, загрузка и печать расчёта</summary>
        <div class="elegso-lease-head">
          <div class="elegso-lease-title">
            <p class="elegso-lease-eyebrow">Онлайн-калькулятор ЭЛЕГСО</p>
            <h2 id="elegso-lease-title">Сальдо встречных обязательств</h2>
            <p>Расчёт завершающей обязанности сторон по договору выкупного лизинга. Все введённые данные обрабатываются только в вашем браузере.</p>
          </div>
          <div class="elegso-lease-toolbar" aria-label="Действия с расчётом">
            <input data-import-file type="file" accept="application/json,.json" hidden>
            <button class="elegso-lease-btn" type="button" data-action="save">Сохранить JSON</button>
            <button class="elegso-lease-btn" type="button" data-action="load">Загрузить JSON</button>
            <button class="elegso-lease-btn is-danger" type="button" data-action="reset">Сбросить</button>
            <button class="elegso-lease-btn is-primary" type="button" data-action="print">Печать расчёта</button>
          </div>
        </div>
      </details>

      <p class="elegso-lease-footer-note"><strong>Правовое основание.</strong> Расчёт выполняется по логике пунктов 3.2–3.6 Постановления Пленума Высшего Арбитражного Суда Российской Федерации от 14.03.2014 №17 «Об отдельных вопросах, связанных с договором выкупного лизинга». Полученный результат следует проверять по документам конкретного дела.</p>
      <div class="elegso-lease-save-status" data-save-status aria-live="polite"></div>
    </section>
  `;
}
