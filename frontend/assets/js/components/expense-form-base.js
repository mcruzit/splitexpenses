import { LitElement, html, css } from 'https://cdn.jsdelivr.net/gh/lit/dist@3/core/lit-core.min.js';
import { editorialStyles } from '../styles/editorial-styles.js';
import { CATEGORIES, CURRENCY_LIST, CURRENCIES, ICONS } from '../constants.js';
import { formatMoney, getInitials, getTodayISO, normalizeCurrency, parseDecimalInput, roundMoney } from '../utils.js';

export class ExpenseFormBase extends LitElement {
  static styles = [
    editorialStyles,
    css`
      :host {
        display: flex;
        flex-direction: column;
        height: 100%;
        background: var(--ed-surface-lowest);
        color: var(--ed-on-surface);
        overflow: hidden;
      }

      .currency-row {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
        flex-wrap: wrap;
      }

      .currency-pills {
        display: flex;
        align-items: center;
        gap: 4px;
        flex-wrap: wrap;
      }

      .cat-grid {
        display: flex;
        flex-wrap: wrap;
        gap: 7px;
      }

      .payer-grid {
        display: grid;
        grid-template-columns: repeat(auto-fill, minmax(84px, 1fr));
        gap: 7px;
      }

      .payer-chip {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        gap: 6px;
        padding: 7px 10px;
        border-radius: var(--ed-radius-full);
        background: var(--ed-surface);
        color: var(--ed-on-surface-variant);
        border: 1px solid color-mix(in srgb, var(--ed-outline-variant) 75%, transparent);
        font-size: 12.5px;
        font-weight: 700;
        min-width: 0;
        transition: background-color var(--ed-dur-state) ease-out, color var(--ed-dur-state) ease-out;
      }

      .payer-chip.active {
        background: var(--ed-primary);
        color: var(--ed-on-primary);
        border-color: var(--ed-primary);
      }

      .payer-chip .avatar-dot {
        width: 20px;
        height: 20px;
        border-radius: 9999px;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        font-size: 10px;
        font-weight: 700;
        background: var(--ed-surface-high);
        color: var(--ed-on-surface);
        flex-shrink: 0;
      }

      .payer-chip.active .avatar-dot {
        background: rgba(255, 255, 255, 0.22);
        color: var(--ed-on-primary);
      }

      .split-section {
        display: flex;
        flex-direction: column;
        gap: 10px;
      }

      .split-header {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
      }

      .split-list {
        background: var(--ed-surface);
        border-radius: var(--ed-radius-xl);
        border: 1px solid color-mix(in srgb, var(--ed-outline-variant) 65%, transparent);
        overflow: hidden;
      }

      .split-row {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 10px;
        padding: 10px 14px;
        cursor: pointer;
      }

      .split-row + .split-row {
        border-top: 1px solid var(--ed-surface-container);
      }

      .split-row-left {
        display: flex;
        align-items: center;
        gap: 10px;
        min-width: 0;
      }

      .split-checkbox {
        width: 18px;
        height: 18px;
        accent-color: var(--ed-primary);
        cursor: pointer;
        flex-shrink: 0;
      }

      .exact-input-wrap {
        display: flex;
        align-items: center;
        gap: 6px;
        width: 120px;
        flex-shrink: 0;
      }

      .exact-input {
        width: 100%;
        padding: 6px 10px;
        border-radius: var(--ed-radius-sm);
        border: 1px solid var(--ed-outline-variant);
        background: var(--ed-surface-lowest);
        color: var(--ed-on-surface);
        font-family: var(--ed-font-sans);
        font-size: 14px;
        font-weight: 700;
        text-align: right;
        font-variant-numeric: tabular-nums;
      }

      .exact-input:focus {
        outline: none;
        border-color: var(--ed-primary);
        box-shadow: 0 0 0 2px color-mix(in srgb, var(--ed-primary) 16%, transparent);
      }

      .split-helper-row {
        display: flex;
        justify-content: flex-end;
      }

      /* ---- Cotización / Conversión ---- */
      .rate-box {
        background: var(--ed-surface-low);
        border-radius: var(--ed-radius-lg);
        padding: 12px 14px;
        border: 1px solid color-mix(in srgb, var(--ed-outline-variant) 65%, transparent);
        display: flex;
        flex-direction: column;
        gap: 10px;
      }

      .rate-header {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
        flex-wrap: wrap;
      }

      .rate-title-group {
        display: flex;
        align-items: center;
        gap: 6px;
        flex-wrap: wrap;
      }

      .rate-input-row {
        display: flex;
        align-items: center;
        gap: 8px;
        font-size: 13.5px;
        font-weight: 700;
      }

      .rate-input {
        width: 112px;
        padding: 7px 10px;
        border-radius: var(--ed-radius-sm);
        border: 1px solid var(--ed-outline-variant);
        background: var(--ed-surface-lowest);
        color: var(--ed-on-surface);
        font-family: var(--ed-font-sans);
        font-size: 14px;
        font-weight: 700;
        text-align: right;
        font-variant-numeric: tabular-nums;
      }

      .rate-input:focus {
        outline: none;
        border-color: var(--ed-primary);
        box-shadow: 0 0 0 2px color-mix(in srgb, var(--ed-primary) 16%, transparent);
      }

      .rate-footer {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
        font-size: 12px;
      }

      .rate-refresh-btn {
        display: inline-flex;
        align-items: center;
        gap: 4px;
        padding: 4px 10px;
        border-radius: var(--ed-radius-full);
        background: var(--ed-surface-lowest);
        color: var(--ed-primary);
        border: 1px solid color-mix(in srgb, var(--ed-outline-variant) 75%, transparent);
        font-size: 11.5px;
        font-weight: 700;
      }

      .rate-refresh-btn svg {
        width: 13px;
        height: 13px;
      }

      @keyframes rateSpin {
        to { transform: rotate(360deg); }
      }

      .spinning svg {
        animation: rateSpin 0.9s linear infinite;
      }

      /* ---- Desktop Modal 2 columnas (3D) ---- */
      .form-grid,
      .form-col {
        display: flex;
        flex-direction: column;
        gap: 16px;
        min-width: 0;
      }

      .desktop-cancel-btn {
        display: none;
      }

      .footer-actions {
        display: flex;
        align-items: center;
        gap: 10px;
      }

      @media (min-width: 840px) {
        .modal-header {
          padding: 16px 24px;
        }

        .modal-body {
          padding: 20px 24px;
        }

        .form-grid {
          display: grid;
          grid-template-columns: minmax(0, 1.05fr) minmax(0, 0.95fr);
          gap: 24px;
          align-items: start;
        }

        .modal-footer {
          padding: 14px 24px;
        }

        .footer-actions {
          justify-content: flex-end;
        }

        .desktop-cancel-btn {
          display: inline-flex;
        }

        .footer-actions .ed-btn-primary.full {
          width: auto;
          min-width: 190px;
        }
      }
    `
  ];

  static properties = {
    _uuid: { state: true },
    people: { state: true },
    defaultCurrency: { state: true },
    expense: { state: true },
    _description: { state: true },
    _amountRaw: { state: true },
    _currency: { state: true },
    _category: { state: true },
    _date: { state: true },
    _payerId: { state: true },
    _splitType: { state: true },
    _selectedParticipantIds: { state: true },
    _exactAmounts: { state: true },
    _exchangeRateRaw: { state: true },
    _rateSource: { state: true },
    _rateSourceLabel: { state: true },
    _isLoadingRate: { state: true },
    _rateError: { state: true },
    _initialized: { state: true },
  };

  constructor() {
    super();
    this.people = [];
    this.defaultCurrency = 'ARS';
    this.expense = null;
    this._description = '';
    this._amountRaw = '';
    this._currency = 'ARS';
    this._category = 'comida';
    this._date = getTodayISO();
    this._payerId = null;
    this._splitType = 'equal';
    this._selectedParticipantIds = [];
    this._exactAmounts = {};
    this._exchangeRateRaw = '';
    this._rateSource = 'auto';
    this._rateSourceLabel = '';
    this._isLoadingRate = false;
    this._rateError = '';
    this._initialized = false;
  }

  get isEditMode() {
    return false;
  }

  willUpdate(changedProps) {
    if (!this._initialized && this.people && this.people.length > 0) {
      if (this.isEditMode && !this.expense) return;
      this._initializeFormState();
    } else if (changedProps.has('expense') && this.expense) {
      this._initializeFormState();
    }
  }

  _initializeFormState() {
    this._initialized = true;
    const allIds = (this.people || []).map(p => Number(p.id));

    if (this.isEditMode && this.expense) {
      this._description = this.expense.description || '';
      this._amountRaw = this.expense.amount !== undefined && this.expense.amount !== null
        ? String(this.expense.amount).replace('.', ',')
        : '';
      this._currency = normalizeCurrency(this.expense.currency || this.defaultCurrency || 'ARS');
      this._category = this.expense.category || 'otros';
      this._date = this.expense.date ? String(this.expense.date).slice(0, 10) : getTodayISO();
      this._payerId = Number(this.expense.person_id) || allIds[0] || null;
      this._splitType = this.expense.split_type === 'exact' ? 'exact' : 'equal';

      if (Array.isArray(this.expense.splits) && this.expense.splits.length > 0) {
        this._selectedParticipantIds = this.expense.splits.map(s => Number(s.person_id));
        const exactMap = {};
        for (const id of allIds) {
          const found = this.expense.splits.find(s => Number(s.person_id) === id);
          exactMap[id] = found ? String(found.amount).replace('.', ',') : '';
        }
        this._exactAmounts = exactMap;
      } else {
        this._selectedParticipantIds = [...allIds];
        this._exactAmounts = {};
      }

      const defaultCurr = normalizeCurrency(this.defaultCurrency || 'ARS');
      if (this._currency !== defaultCurr) {
        if (Number(this.expense.exchange_rate) > 0) {
          this._exchangeRateRaw = String(this.expense.exchange_rate).replace('.', ',');
          this._rateSource = this.expense.rate_source === 'manual' ? 'manual' : 'auto';
          this._rateSourceLabel = this._rateSource === 'manual' ? 'Manual' : 'Guardada';
          this._rateError = '';
        } else {
          this._exchangeRateRaw = '';
          this.fetchExchangeRate(this._currency);
        }
      } else {
        this._resetRateState();
      }
    } else {
      this._description = '';
      this._amountRaw = '';
      this._currency = normalizeCurrency(this.defaultCurrency || 'ARS');
      this._category = 'comida';
      this._date = getTodayISO();
      this._payerId = allIds[0] || null;
      this._splitType = 'equal';
      this._selectedParticipantIds = [...allIds];
      this._exactAmounts = {};
      this._resetRateState();
    }
  }

  _resetRateState() {
    this._exchangeRateRaw = '';
    this._rateSource = 'auto';
    this._rateSourceLabel = '';
    this._isLoadingRate = false;
    this._rateError = '';
  }

  selectCurrency(code) {
    const next = normalizeCurrency(code);
    if (this._currency === next) return;
    this._currency = next;
    const defaultCurr = normalizeCurrency(this.defaultCurrency || 'ARS');
    if (next === defaultCurr) {
      this._resetRateState();
    } else {
      this._exchangeRateRaw = '';
      this._rateError = '';
      this.fetchExchangeRate(next);
    }
  }

  async fetchExchangeRate(fromCurr = this._currency) {
    const from = normalizeCurrency(fromCurr);
    const to = normalizeCurrency(this.defaultCurrency || 'ARS');
    if (from === to) {
      this._resetRateState();
      return;
    }

    this._isLoadingRate = true;
    this._rateError = '';
    try {
      const response = await fetch(`/api/exchange-rates?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`);
      const data = await response.json().catch(() => null);
      if (this._currency !== from) return;
      if (!response.ok || !(Number(data?.rate) > 0)) {
        throw new Error(data?.error || 'Sin cotización disponible.');
      }
      this._exchangeRateRaw = String(data.rate).replace('.', ',');
      this._rateSource = 'auto';
      this._rateSourceLabel = data.stale ? `${data.source_label} (caché)` : (data.source_label || 'Automática');
    } catch {
      if (this._currency !== from) return;
      this._rateError = 'Sin cotización automática. Podés ingresarla manualmente.';
      if (!this._exchangeRateRaw) {
        this._rateSource = 'manual';
        this._rateSourceLabel = 'Manual';
      }
    } finally {
      if (this._currency === from) {
        this._isLoadingRate = false;
      }
    }
  }

  firstUpdated() {
    const input = this.shadowRoot?.getElementById('gasto-monto');
    if (input && !this.isEditMode) {
      setTimeout(() => input.focus(), 220);
    }
  }

  getParsedAmount() {
    const val = parseDecimalInput(this._amountRaw);
    return Number.isFinite(val) && val > 0 ? roundMoney(val) : 0;
  }

  getEqualPreviewAmount(personId) {
    const total = this.getParsedAmount();
    const count = this._selectedParticipantIds.length;
    if (!(total > 0) || count === 0) return 0;
    const idx = this._selectedParticipantIds.indexOf(Number(personId));
    if (idx === -1) return 0;
    const totalCents = Math.round(total * 100);
    const base = Math.floor(totalCents / count);
    const rem = totalCents - base * count;
    return (base + (idx < rem ? 1 : 0)) / 100;
  }

  getExactSum() {
    let sum = 0;
    for (const p of this.people || []) {
      const val = parseDecimalInput(this._exactAmounts[Number(p.id)] ?? '');
      if (Number.isFinite(val) && val > 0) {
        sum += val;
      }
    }
    return roundMoney(sum);
  }

  render() {
    const title = this.isEditMode ? 'Editar Gasto' : 'Agregar Gasto';
    const submitLabel = this.isEditMode ? 'Actualizar Gasto' : 'Guardar Gasto';

    if (!this.people || this.people.length === 0) {
      return html`
        <div class="modal-shell">
          <header class="modal-header">
            <button type="button" class="ed-btn-icon dark" aria-label="Cerrar" @click=${() => this.dismiss()}>
              ${ICONS.close()}
            </button>
            <h1 class="title-md">${title}</h1>
            <div style="width:38px;"></div>
          </header>
          <div class="modal-body">
            <div class="ed-empty" style="flex:1;">
              <div class="ed-empty-icon">${ICONS.users()}</div>
              <h3 class="title-md">No hay personas</h3>
              <p>Debes agregar al menos una persona al grupo para poder cargar gastos.</p>
            </div>
          </div>
        </div>
      `;
    }

    const activeCurrency = CURRENCIES[normalizeCurrency(this._currency)] || CURRENCIES.ARS;
    const parsedTotal = this.getParsedAmount();
    const equalCount = this._selectedParticipantIds.length;
    const equalPerPerson = equalCount > 0 && parsedTotal > 0 ? roundMoney(parsedTotal / equalCount) : 0;

    const exactSum = this.getExactSum();
    const exactDiff = roundMoney(parsedTotal - exactSum);
    const exactMatches = parsedTotal > 0 && Math.abs(exactDiff) <= 0.02;

    return html`
      <div class="modal-shell">
        <header class="modal-header">
          <button type="button" class="ed-btn-icon dark" aria-label="Cerrar" @click=${() => this.dismiss()}>
            ${ICONS.close()}
          </button>
          <h1 class="title-md">${title}</h1>
          ${this.isEditMode
            ? html`
              <button
                type="button"
                class="ed-btn-icon danger"
                aria-label="Eliminar gasto"
                @click=${() => this.dismiss(null, 'delete')}
              >
                ${ICONS.trash()}
              </button>
            `
            : html`<div style="width:38px;"></div>`}
        </header>

        <main class="modal-body">
          <div class="form-grid">
            <div class="form-col">
              <section class="ed-amount-box" aria-label="Monto y moneda">
                <div class="currency-row">
                  <label for="gasto-monto" class="label-sm text-muted">Monto</label>
                  <div class="currency-pills" role="group" aria-label="Moneda">
                    ${CURRENCY_LIST.map(curr => html`
                      <button
                        type="button"
                        class="ed-chip sm ${this._currency === curr.code ? 'active' : ''}"
                        @click=${() => this.selectCurrency(curr.code)}
                      >
                        ${curr.shortLabel}
                      </button>
                    `)}
                  </div>
                </div>
                <div class="ed-amount-row">
                  <span class="headline-md text-muted">${activeCurrency.prefix}</span>
                  <input
                    id="gasto-monto"
                    class="ed-amount-input"
                    type="text"
                    inputmode="decimal"
                    placeholder="0,00"
                    .value=${this._amountRaw}
                    @input=${(e) => { this._amountRaw = e.target.value; }}
                  />
                </div>
              </section>

              ${this._currency !== normalizeCurrency(this.defaultCurrency || 'ARS')
                ? this.renderExchangeRateBox(parsedTotal)
                : ''}

              <label class="field">
                <span class="label-md text-muted">Descripción</span>
                <input
                  id="input-descripcion-gasto"
                  class="ed-input"
                  type="text"
                  placeholder="Ej. Cena en la playa"
                  .value=${this._description}
                  @input=${(e) => { this._description = e.target.value; }}
                />
              </label>

              <section class="field" aria-label="Categoría">
                <span class="label-md text-muted">Categoría</span>
                <div class="cat-grid">
                  ${CATEGORIES.map(cat => html`
                    <button
                      type="button"
                      class="ed-chip sm ${this._category === cat.id ? 'active-soft' : ''}"
                      @click=${() => { this._category = cat.id; }}
                    >
                      ${cat.icon()}
                      <span>${cat.label}</span>
                    </button>
                  `)}
                </div>
              </section>

              <label class="field">
                <span class="label-md text-muted">Fecha</span>
                <div class="input-icon-wrap">
                  <span class="leading-icon">${ICONS.calendar()}</span>
                  <input
                    id="input-fecha-gasto"
                    class="ed-input with-icon"
                    type="date"
                    .value=${this._date}
                    @input=${(e) => { this._date = e.target.value; }}
                  />
                </div>
              </label>
            </div>

            <div class="form-col">
              <section class="field" aria-label="Pagado por">
                <span class="label-md text-muted">Pagado por</span>
                <div class="payer-grid">
                  ${this.people.map(person => html`
                    <button
                      type="button"
                      class="payer-chip ${Number(this._payerId) === Number(person.id) ? 'active' : ''}"
                      @click=${() => { this._payerId = Number(person.id); }}
                    >
                      <span class="avatar-dot">${getInitials(person.name)}</span>
                      <span class="truncate">${person.name}</span>
                    </button>
                  `)}
                </div>
              </section>

              <section class="split-section" aria-labelledby="division-heading">
                <div class="split-header">
                  <h2 id="division-heading" class="label-md text-muted" style="margin:0;">División del gasto</h2>
                  ${this._splitType === 'equal'
                    ? html`<span class="label-sm text-secondary tabular-nums">${formatMoney(equalPerPerson, this._currency)} c/u</span>`
                    : html`
                      <span class="label-sm tabular-nums ${exactMatches ? 'text-secondary' : 'text-error'}">
                        ${parsedTotal === 0
                          ? 'Ingresá el monto'
                          : exactMatches
                            ? 'Cuadra exacto'
                            : exactDiff > 0
                              ? `Faltan ${formatMoney(exactDiff, this._currency)}`
                              : `Sobra ${formatMoney(Math.abs(exactDiff), this._currency)}`}
                      </span>
                    `}
                </div>

                <div class="ed-segmented" role="tablist" aria-label="Modo de división">
                  <button
                    type="button"
                    role="tab"
                    aria-selected=${this._splitType === 'equal'}
                    class="${this._splitType === 'equal' ? 'active' : ''}"
                    @click=${() => this.switchSplitType('equal')}
                  >
                    Partes iguales
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected=${this._splitType === 'exact'}
                    class="${this._splitType === 'exact' ? 'active' : ''}"
                    @click=${() => this.switchSplitType('exact')}
                  >
                    Montos desiguales
                  </button>
                </div>

                ${this._splitType === 'exact' && parsedTotal > 0
                  ? html`
                    <div class="split-helper-row">
                      <button type="button" class="ed-chip sm" @click=${this.fillExactEqually}>
                        Repartir en partes iguales
                      </button>
                    </div>
                  `
                  : ''}

                <div class="split-list">
                  ${this.people.map(person => {
                    const pid = Number(person.id);
                    if (this._splitType === 'equal') {
                      const checked = this._selectedParticipantIds.includes(pid);
                      return html`
                        <label class="split-row">
                          <div class="split-row-left">
                            <input
                              type="checkbox"
                              class="split-checkbox"
                              .checked=${checked}
                              @change=${(e) => this.toggleParticipant(pid, e.target.checked)}
                            />
                            <span class="body-md truncate">${person.name}</span>
                          </div>
                          <span class="label-lg tabular-nums ${checked ? '' : 'text-muted'}">
                            ${checked ? formatMoney(this.getEqualPreviewAmount(pid), this._currency) : '—'}
                          </span>
                        </label>
                      `;
                    }

                    return html`
                      <div class="split-row" style="cursor:default;">
                        <span class="body-md truncate">${person.name}</span>
                        <div class="exact-input-wrap">
                          <span class="label-sm text-muted">${activeCurrency.prefix}</span>
                          <input
                            type="text"
                            inputmode="decimal"
                            class="exact-input"
                            placeholder="0,00"
                            .value=${this._exactAmounts[pid] ?? ''}
                            @input=${(e) => this.updateExactAmount(pid, e.target.value)}
                          />
                        </div>
                      </div>
                    `;
                  })}
                </div>
              </section>
            </div>
          </div>
        </main>

        <footer class="modal-footer">
          <div class="footer-actions">
            <button type="button" class="ed-btn-secondary desktop-cancel-btn" @click=${() => this.dismiss()}>
              Cancelar
            </button>
            <button type="button" class="ed-btn-primary full" @click=${this.submitForm}>
              ${submitLabel}
            </button>
          </div>
        </footer>
      </div>
    `;
  }

  switchSplitType(type) {
    if (this._splitType === type) return;
    if (type === 'exact' && Object.keys(this._exactAmounts).length === 0) {
      this.fillExactEqually();
    }
    this._splitType = type;
  }

  fillExactEqually() {
    const next = {};
    const ids = this._selectedParticipantIds.length > 0
      ? this._selectedParticipantIds
      : (this.people || []).map(p => Number(p.id));
    const total = this.getParsedAmount();
    const totalCents = Math.round(total * 100);
    const base = ids.length > 0 ? Math.floor(totalCents / ids.length) : 0;
    const rem = ids.length > 0 ? totalCents - base * ids.length : 0;

    for (const p of this.people || []) {
      const pid = Number(p.id);
      const idx = ids.indexOf(pid);
      if (idx > -1 && total > 0) {
        const share = (base + (idx < rem ? 1 : 0)) / 100;
        next[pid] = share.toFixed(2).replace('.', ',');
      } else {
        next[pid] = '';
      }
    }
    this._exactAmounts = next;
  }

  toggleParticipant(personId, isChecked) {
    const current = new Set(this._selectedParticipantIds);
    if (isChecked) {
      current.add(personId);
    } else {
      current.delete(personId);
    }
    this._selectedParticipantIds = Array.from(current);
  }

  updateExactAmount(personId, value) {
    this._exactAmounts = {
      ...this._exactAmounts,
      [personId]: value
    };
  }

  submitForm() {
    const description = this._description.trim();
    const amount = this.getParsedAmount();
    const person_id = Number(this._payerId);
    const currency = normalizeCurrency(this._currency);
    const category = this._category || 'otros';
    const date = this._date || getTodayISO();

    if (!description) {
      this.showAlert('Por favor, ingresá una descripción para el gasto.');
      return;
    }
    if (!(amount > 0)) {
      this.showAlert('Por favor, ingresá un monto mayor a cero.');
      return;
    }
    if (!person_id) {
      this.showAlert('Por favor, seleccioná quién pagó el gasto.');
      return;
    }

    let splits = [];
    if (this._splitType === 'equal') {
      if (this._selectedParticipantIds.length === 0) {
        this.showAlert('Seleccioná al menos una persona para dividir el gasto.');
        return;
      }
      splits = this._selectedParticipantIds.map(pid => ({
        person_id: pid,
        amount: this.getEqualPreviewAmount(pid)
      }));
    } else {
      for (const p of this.people || []) {
        const pid = Number(p.id);
        const raw = this._exactAmounts[pid];
        if (!raw || String(raw).trim() === '') continue;
        const val = parseDecimalInput(raw);
        if (!Number.isFinite(val) || val < 0) {
          this.showAlert(`El monto de ${p.name} no es válido.`);
          return;
        }
        if (val > 0) {
          splits.push({ person_id: pid, amount: roundMoney(val) });
        }
      }
      if (splits.length === 0) {
        this.showAlert('Ingresá al menos un monto individual mayor a cero.');
        return;
      }
      const sum = roundMoney(splits.reduce((acc, s) => acc + s.amount, 0));
      if (Math.abs(sum - amount) > 0.02) {
        this.showAlert(`La suma individual (${formatMoney(sum, currency)}) debe coincidir con el total (${formatMoney(amount, currency)}).`);
        return;
      }
    }

    const defaultCurr = normalizeCurrency(this.defaultCurrency || 'ARS');
    let exchange_rate = 1;
    let rate_source = null;

    if (currency !== defaultCurr) {
      const rawRate = String(this._exchangeRateRaw || '').trim();
      if (rawRate !== '') {
        const parsedRate = parseDecimalInput(rawRate);
        if (!Number.isFinite(parsedRate) || parsedRate <= 0) {
          this.showAlert('La tasa de cambio ingresada no es válida.');
          return;
        }
        exchange_rate = Math.round(parsedRate * 1e6) / 1e6;
        rate_source = this._rateSource === 'manual' ? 'manual' : 'auto';
      } else {
        exchange_rate = null;
        rate_source = null;
      }
    }

    const payload = {
      description,
      amount,
      currency,
      person_id,
      category,
      date,
      split_type: this._splitType,
      splits,
      exchange_rate,
      rate_source
    };

    if (this.isEditMode && this.expense) {
      payload.id = this.expense.id;
    }

    this.dismiss(payload, 'confirm');
  }

  renderExchangeRateBox(parsedTotal) {
    const defaultCurr = normalizeCurrency(this.defaultCurrency || 'ARS');
    const parsedRate = parseDecimalInput(this._exchangeRateRaw);
    const hasValidRate = Number.isFinite(parsedRate) && parsedRate > 0;
    const equivalent = hasValidRate && parsedTotal > 0 ? roundMoney(parsedTotal * parsedRate) : null;

    return html`
      <section class="rate-box" aria-label="Cotización y conversión">
        <div class="rate-header">
          <div class="rate-title-group">
            <span class="label-sm text-muted">Conversión a ${defaultCurr}</span>
            ${this._isLoadingRate
              ? html`<span class="ed-badge neutral">Consultando...</span>`
              : this._rateSourceLabel
                ? html`<span class="ed-badge ${this._rateSource === 'manual' ? 'warning' : 'success'}">${this._rateSourceLabel}</span>`
                : ''}
          </div>
          <button
            type="button"
            class="rate-refresh-btn ${this._isLoadingRate ? 'spinning' : ''}"
            ?disabled=${this._isLoadingRate}
            @click=${() => this.fetchExchangeRate(this._currency)}
          >
            ${ICONS.refresh()}
            <span>Actualizar</span>
          </button>
        </div>

        <div class="rate-input-row">
          <span class="text-muted">1 ${this._currency} =</span>
          <input
            type="text"
            inputmode="decimal"
            class="rate-input"
            placeholder="0,00"
            .value=${this._exchangeRateRaw}
            @input=${(e) => {
              this._exchangeRateRaw = e.target.value;
              this._rateSource = 'manual';
              this._rateSourceLabel = 'Manual';
              this._rateError = '';
            }}
          />
          <span class="text-muted">${defaultCurr}</span>
        </div>

        <div class="rate-footer">
          ${this._rateError
            ? html`<span class="text-error">${this._rateError}</span>`
            : equivalent !== null
              ? html`<span class="text-muted">Equivalente estimado</span><span class="label-md text-primary tabular-nums">≈ ${formatMoney(equivalent, defaultCurr)}</span>`
              : html`<span class="text-muted">Podés ajustar la tasa si pagaste otra cotización.</span>`}
        </div>
      </section>
    `;
  }

  dismiss(data = null, role = null) {
    const modal = this.closest('ion-modal');
    if (modal) {
      modal.dismiss(data, role || (data ? 'confirm' : 'cancel'));
    }
  }

  async showAlert(message, header = 'Atención') {
    const alert = document.createElement('ion-alert');
    alert.header = header;
    alert.message = message;
    alert.buttons = ['OK'];
    document.body.appendChild(alert);
    await alert.present();
  }
}
