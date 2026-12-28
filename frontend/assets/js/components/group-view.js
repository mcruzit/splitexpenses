import { LitElement, html, css } from 'https://cdn.jsdelivr.net/gh/lit/dist@3/core/lit-core.min.js';
import { setGroup, getPushSubscriptionEndpoint } from '../state.js';
import { updateGroupInCache } from '../cache.js';
import { editorialStyles } from '../styles/editorial-styles.js';
import { CATEGORIES, CURRENCY_LIST, ICONS, getCategory } from '../constants.js';
import { formatMoney, formatDateGroupLabel, formatRate, getInitials, normalizeCurrency, roundMoney, CURRENCY_NAMES } from '../utils.js';

const RECENT_GROUPS_KEY = 'gastos_grupos_recientes';

class GroupView extends LitElement {
  static styles = [
    editorialStyles,
    css`
      :host {
        display: block;
        width: 100%;
        height: 100%;
        background: var(--ed-surface);
        color: var(--ed-on-surface);
        overflow: hidden;
      }

      .summary-top {
        display: flex;
        align-items: flex-start;
        justify-content: space-between;
        gap: 10px;
      }

      .secondary-totals {
        display: flex;
        flex-wrap: wrap;
        gap: 8px;
        margin-top: 4px;
      }

      .category-breakdown {
        display: flex;
        flex-direction: column;
        gap: 10px;
        padding-top: 12px;
        border-top: 1px solid var(--ed-surface-container);
      }

      .breakdown-header {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
      }

      .breakdown-grid {
        display: grid;
        grid-template-columns: 1fr 1fr;
        gap: 6px 14px;
      }

      .breakdown-item {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 6px;
      }

      .breakdown-label {
        display: flex;
        align-items: center;
        gap: 6px;
        min-width: 0;
      }

      .dot {
        width: 9px;
        height: 9px;
        border-radius: 9999px;
        flex-shrink: 0;
      }

      .date-group {
        display: flex;
        flex-direction: column;
        gap: 8px;
      }

      .date-group-title {
        padding: 0 4px;
        color: var(--ed-on-surface-variant);
      }

      .expense-row-main {
        display: flex;
        align-items: center;
        gap: 12px;
        min-width: 0;
        flex: 1;
      }

      .expense-row-text {
        min-width: 0;
      }

      .expense-row-title {
        font-size: 14px;
        font-weight: 700;
        color: var(--ed-on-surface);
        margin: 0;
      }

      .expense-row-sub {
        font-size: 12px;
        color: var(--ed-on-surface-variant);
        margin: 2px 0 0;
      }

      .expense-row-right {
        display: flex;
        flex-direction: column;
        align-items: flex-end;
        flex-shrink: 0;
        gap: 2px;
      }

      .expense-amount {
        font-size: 14.5px;
        font-weight: 700;
        color: var(--ed-on-surface);
        font-variant-numeric: tabular-nums;
      }

      .expense-amount.alt-currency {
        color: var(--ed-primary);
      }

      /* ---- Deudas ---- */
      .balances-grid {
        display: grid;
        grid-template-columns: 1fr 1fr;
        gap: 8px;
        padding-top: 10px;
        border-top: 1px solid var(--ed-surface-container);
      }

      .balance-tile {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 6px;
        padding: 8px 11px;
        border-radius: var(--ed-radius-md);
        font-size: 12px;
        font-weight: 700;
      }

      .balance-tile.positive {
        background: color-mix(in srgb, var(--ed-secondary-container) 55%, var(--ed-surface-lowest));
        color: var(--ed-on-surface);
      }

      .balance-tile.positive .balance-val {
        color: var(--ed-secondary);
      }

      .balance-tile.negative {
        background: color-mix(in srgb, var(--ed-error-container) 65%, var(--ed-surface-lowest));
        color: var(--ed-on-surface);
      }

      .balance-tile.negative .balance-val {
        color: var(--ed-error);
      }

      .balance-tile.even {
        background: var(--ed-surface-low);
        color: var(--ed-on-surface-variant);
      }

      .debt-card-top {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 10px;
      }

      .debt-card-left {
        display: flex;
        align-items: center;
        gap: 10px;
        min-width: 0;
      }

      .debt-card-actions {
        display: flex;
        justify-content: flex-end;
      }

      .debt-settled {
        background: var(--ed-surface-low);
        border: 1px solid color-mix(in srgb, var(--ed-outline-variant) 50%, transparent);
        border-radius: var(--ed-radius-xl);
        padding: 13px 14px;
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 10px;
      }

      .currency-group-block {
        display: flex;
        flex-direction: column;
        gap: 10px;
      }

      .currency-group-header {
        display: flex;
        align-items: baseline;
        justify-content: space-between;
        padding: 4px 4px 2px;
        border-bottom: 1px solid color-mix(in srgb, var(--ed-outline-variant) 45%, transparent);
      }

      .mode-note {
        margin: 0;
        padding: 8px 10px;
        border-radius: var(--ed-radius-md);
        background: var(--ed-surface-low);
        color: var(--ed-on-surface-variant);
        font-size: 12px;
        line-height: 16px;
      }

      .unified-total-pill {
        display: inline-flex;
        align-items: center;
        gap: 5px;
        margin-top: 6px;
        padding: 4px 10px;
        border-radius: var(--ed-radius-full);
        background: var(--ed-surface-low);
        color: var(--ed-on-surface-variant);
        font-size: 12px;
        font-weight: 700;
        font-variant-numeric: tabular-nums;
      }

      .expense-converted {
        font-size: 11.5px;
        color: var(--ed-on-surface-variant);
        font-variant-numeric: tabular-nums;
      }

      .strike {
        text-decoration: line-through;
        color: var(--ed-on-surface-variant);
      }

      /* ---- Personas ---- */
      .invite-box {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 10px;
        background: var(--ed-surface-low);
        border-radius: var(--ed-radius-md);
        padding: 10px 12px;
      }

      .person-row-left {
        display: flex;
        align-items: center;
        gap: 12px;
        min-width: 0;
      }

      .person-actions {
        display: flex;
        align-items: center;
        gap: 6px;
        flex-shrink: 0;
      }

      /* ---- Inline Edit Group Sheet ---- */
      .sheet-backdrop {
        position: absolute;
        inset: 0;
        z-index: 60;
        background: rgba(28, 28, 24, 0.42);
        display: flex;
        align-items: flex-end;
        justify-content: center;
        padding: 16px;
      }

      @media (min-width: 560px) {
        .sheet-backdrop {
          align-items: center;
        }
      }

      .sheet-card {
        width: 100%;
        background: var(--ed-surface-lowest);
        border-radius: var(--ed-radius-xl);
        padding: 18px;
        border: 1px solid var(--ed-outline-variant);
        box-shadow: var(--ed-shadow);
        display: flex;
        flex-direction: column;
        gap: 14px;
      }

      .loading-wrap {
        flex: 1;
        display: flex;
        flex-direction: column;
        align-items: center;
        justify-content: center;
        gap: 10px;
        color: var(--ed-on-surface-variant);
      }

      @keyframes spin {
        to { transform: rotate(360deg); }
      }

      .spinning svg {
        animation: spin 0.9s linear infinite;
      }

      /* ---- Desktop Todo-en-uno (2D) ---- */
      .desktop-add-btn,
      .desktop-add-person-btn {
        display: none;
      }

      .group-pane {
        display: none;
        flex-direction: column;
        gap: 16px;
        min-width: 0;
      }

      .group-pane.is-active {
        display: flex;
      }

      .group-right-stack {
        display: contents;
      }

      .filters-bar {
        display: flex;
        flex-direction: column;
        gap: 10px;
      }

      @media (min-width: 1024px) {
        .ed-tab-bar,
        .ed-fab {
          display: none !important;
        }

        .desktop-add-btn {
          display: inline-flex;
          margin-left: 6px;
        }

        .desktop-add-person-btn {
          display: inline-flex;
        }

        .group-layout {
          display: grid;
          grid-template-columns: minmax(0, 1.6fr) minmax(350px, 1fr);
          gap: 28px;
          align-items: start;
        }

        .group-pane {
          display: flex !important;
        }

        .group-right-stack {
          display: flex;
          flex-direction: column;
          gap: 24px;
          min-width: 0;
        }

        .ed-summary-card.has-breakdown {
          display: grid;
          grid-template-columns: minmax(0, 1fr) minmax(0, 1.15fr);
          gap: 24px;
          align-items: center;
        }

        .ed-summary-card.has-breakdown .category-breakdown {
          padding-top: 0;
          border-top: none;
          padding-left: 24px;
          border-left: 1px solid var(--ed-surface-container);
        }

        .filters-bar {
          flex-direction: row;
          flex-wrap: wrap;
          align-items: center;
          justify-content: space-between;
          gap: 10px 16px;
        }
      }
    `
  ];

  static properties = {
    group: { state: true },
    _router: { state: true },
    _uuid: { state: true },
    activeTab: { state: true },
    filteredExpenses: { state: true },
    expenseFilter: { state: true },
    currencyFilter: { state: true },
    totalsByCurrency: { state: true },
    activeSummaryCurrency: { state: true },
    activeBalanceCurrency: { state: true },
    isRefreshing: { state: true },
    isUpdatingSettlementMode: { state: true },
    showEditGroupSheet: { state: true },
    editGroupNameDraft: { state: true },
    editGroupCurrencyDraft: { state: true },
    editGroupModeDraft: { state: true },
  };

  constructor() {
    super();
    this.group = null;
    this._router = null;
    this._uuid = null;
    this.activeTab = 'expenses';
    this.filteredExpenses = [];
    this.expenseFilter = 'all';
    this.currencyFilter = 'all';
    this.totalsByCurrency = {};
    this.activeSummaryCurrency = null;
    this.activeBalanceCurrency = null;
    this.isRefreshing = false;
    this.isUpdatingSettlementMode = false;
    this.showEditGroupSheet = false;
    this.editGroupNameDraft = '';
    this.editGroupCurrencyDraft = 'ARS';
    this.editGroupModeDraft = 'per_currency';
  }

  connectedCallback() {
    super.connectedCallback();
    this.fetchGroupDetails();
    this.connectWebSocket();

    if ('serviceWorker' in navigator) {
      this.swMessageHandler = (event) => {
        if (!event.data) return;

        if (event.data.type === 'SYNC_COMPLETE') {
          this.presentToast('¡Sincronización completada!', 'success');
          this.fetchGroupDetails();
        }

        if (event.data.type === 'CACHE_UPDATED') {
          const requestUrl = new URL(event.data.url);
          if (requestUrl.pathname === `/api/groups/${this._uuid}`) {
            this.group = event.data.data;
            setGroup(this.group);
            this.filterAndCalculateExpenses();
          }
        }
      };
      navigator.serviceWorker.addEventListener('message', this.swMessageHandler);
    }
  }

  disconnectedCallback() {
    super.disconnectedCallback();
    if (this.socket) {
      this.socket.close();
    }
    if ('serviceWorker' in navigator && this.swMessageHandler) {
      navigator.serviceWorker.removeEventListener('message', this.swMessageHandler);
    }
  }

  connectWebSocket() {
    const wsProtocol = window.location.protocol === 'https:' ? 'wss' : 'ws';
    this.socket = new WebSocket(`${wsProtocol}://${window.location.host}/api/groups/${this._uuid}/ws`);

    this.socket.onmessage = (event) => {
      try {
        const message = JSON.parse(event.data);
        if (message.type === 'GROUP_UPDATED') {
          this.fetchGroupDetails();
        }
      } catch (err) {
        console.warn('WebSocket message parse error:', err);
      }
    };

    this.socket.onerror = (error) => {
      console.error('WebSocket error:', error);
    };
  }

  async fetchGroupDetails() {
    if (!this._uuid) return;
    try {
      const response = await fetch(`/api/groups/${this._uuid}`);
      if (!response.ok) throw new Error('No se pudo cargar la información del grupo.');
      this.group = await response.json();
      await updateGroupInCache(this._uuid, this.group);
      setGroup(this.group);
      this.updateRecentGroupName(this._uuid, this.group.name);
      this.filterAndCalculateExpenses();
    } catch (error) {
      console.error('Error fetching group details:', error);
      this.presentToast('Error al cargar el grupo. Intenta de nuevo.', 'danger');
    }
  }

  async handleManualRefresh() {
    this.isRefreshing = true;
    await this.fetchGroupDetails();
    setTimeout(() => { this.isRefreshing = false; }, 350);
  }

  filterAndCalculateExpenses() {
    const expenses = this.group?.expenses || [];

    this.filteredExpenses = expenses.filter(expense => {
      const matchesPerson = this.expenseFilter === 'all' || Number(expense.person_id) === Number(this.expenseFilter);
      const matchesCurrency = this.currencyFilter === 'all' || normalizeCurrency(expense.currency) === this.currencyFilter;
      return matchesPerson && matchesCurrency;
    });

    const totals = {};
    for (const expense of this.filteredExpenses) {
      const curr = normalizeCurrency(expense.currency);
      totals[curr] = roundMoney((totals[curr] || 0) + Number(expense.amount || 0));
    }
    this.totalsByCurrency = totals;

    const currencies = Object.keys(totals);
    const defaultCurr = normalizeCurrency(this.group?.default_currency || 'ARS');
    const canConsolidateFiltered = this.getConsolidatedFilteredTotal(defaultCurr) !== null;

    if (this.activeSummaryCurrency === 'ALL_CONSOLIDATED' && currencies.length > 1 && canConsolidateFiltered) {
      // Mantener vista consolidada de categorías
    } else if (!this.activeSummaryCurrency || !totals[this.activeSummaryCurrency]) {
      this.activeSummaryCurrency = totals[defaultCurr] ? defaultCurr : (currencies[0] || defaultCurr);
    }

    const balanceCurrencies = Object.keys(this.getComputedBalancesByCurrency());
    if (!this.activeBalanceCurrency || !balanceCurrencies.includes(this.activeBalanceCurrency)) {
      this.activeBalanceCurrency = balanceCurrencies.includes(defaultCurr)
        ? defaultCurr
        : (balanceCurrencies[0] || defaultCurr);
    }
  }

  getGroupUsedCurrencies() {
    const set = new Set();
    for (const exp of this.group?.expenses || []) {
      set.add(normalizeCurrency(exp.currency));
    }
    return Array.from(set);
  }

  getConsolidatedFilteredTotal(defaultCurr) {
    if (!this.filteredExpenses || this.filteredExpenses.length === 0) return 0;
    let sum = 0;
    for (const exp of this.filteredExpenses) {
      const curr = normalizeCurrency(exp.currency);
      if (curr === defaultCurr) {
        sum += Number(exp.amount || 0);
      } else if (Number(exp.exchange_rate) > 0) {
        sum += Number(exp.amount || 0) * Number(exp.exchange_rate);
      } else {
        return null;
      }
    }
    return roundMoney(sum);
  }

  getComputedBalancesByCurrency() {
    if (this.group?.balances && Object.keys(this.group.balances).length > 0) {
      return this.group.balances;
    }
    // Fallback client-side para datos cacheados antes de la migración
    const people = this.group?.people || [];
    const expenses = this.group?.expenses || [];
    if (people.length === 0 || expenses.length === 0) return {};

    const byCurr = {};
    for (const exp of expenses) {
      const curr = normalizeCurrency(exp.currency);
      if (!byCurr[curr]) {
        byCurr[curr] = new Map(people.map(p => [Number(p.id), 0]));
      }
      const map = byCurr[curr];
      const amount = Number(exp.amount) || 0;
      const payerId = Number(exp.person_id);
      if (map.has(payerId)) map.set(payerId, map.get(payerId) + amount);

      if (Array.isArray(exp.splits) && exp.splits.length > 0) {
        for (const s of exp.splits) {
          const sid = Number(s.person_id);
          if (map.has(sid)) map.set(sid, map.get(sid) - Number(s.amount || 0));
        }
      } else {
        const share = amount / people.length;
        for (const p of people) {
          map.set(Number(p.id), map.get(Number(p.id)) - share);
        }
      }
    }

    const result = {};
    for (const [curr, map] of Object.entries(byCurr)) {
      result[curr] = people.map(p => ({
        person_id: p.id,
        name: p.name,
        balance: roundMoney(map.get(Number(p.id)) || 0),
      }));
    }
    return result;
  }

  getCategoryBreakdown(currencyOrAll) {
    const defaultCurr = normalizeCurrency(this.group?.default_currency || 'ARS');
    const isConsolidated = currencyOrAll === 'ALL_CONSOLIDATED';
    const items = isConsolidated
      ? this.filteredExpenses
      : this.filteredExpenses.filter(e => normalizeCurrency(e.currency) === currencyOrAll);

    let total = 0;
    const byCat = {};
    for (const exp of items) {
      const curr = normalizeCurrency(exp.currency);
      const val = isConsolidated
        ? (curr === defaultCurr ? Number(exp.amount || 0) : Number(exp.amount || 0) * Number(exp.exchange_rate || 0))
        : Number(exp.amount || 0);
      if (!(val > 0)) continue;
      total += val;
      const catId = getCategory(exp.category).id;
      byCat[catId] = (byCat[catId] || 0) + val;
    }

    if (!(total > 0)) return [];

    return CATEGORIES
      .filter(cat => byCat[cat.id] > 0)
      .map(cat => ({
        ...cat,
        amount: roundMoney(byCat[cat.id]),
        percent: Math.round((byCat[cat.id] / total) * 100),
      }))
      .sort((a, b) => b.amount - a.amount);
  }

  getGroupedExpenses() {
    const groups = new Map();
    const sorted = [...this.filteredExpenses].sort((a, b) => {
      const da = String(a.date || '').slice(0, 10);
      const db = String(b.date || '').slice(0, 10);
      if (da !== db) return db.localeCompare(da);
      return Number(b.id || 0) - Number(a.id || 0);
    });

    for (const exp of sorted) {
      const key = String(exp.date || '').slice(0, 10) || 'sin-fecha';
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(exp);
    }
    return Array.from(groups.entries());
  }

  getPersonTotals(personId) {
    const totals = {};
    for (const exp of this.group?.expenses || []) {
      if (Number(exp.person_id) === Number(personId)) {
        const curr = normalizeCurrency(exp.currency);
        totals[curr] = roundMoney((totals[curr] || 0) + Number(exp.amount || 0));
      }
    }
    return totals;
  }

  render() {
    if (!this.group) {
      return html`
        <div class="page-shell desktop-wide">
          <header class="page-header compact">
            <div class="header-left">
              <button class="ed-btn-icon dark" type="button" aria-label="Volver" @click=${() => this._router.navigate('/')}>
                ${ICONS.back()}
              </button>
              <h1 class="title-md">Cargando...</h1>
            </div>
          </header>
          <div class="loading-wrap">
            <div class="spinning" style="width:24px;height:24px;color:var(--ed-primary);">${ICONS.refresh()}</div>
            <span class="body-sm">Abriendo bitácora...</span>
          </div>
        </div>
      `;
    }

    const canAddExpense = (this.group.people || []).length > 0;

    return html`
      <div class="page-shell desktop-wide">
        <header class="page-header compact">
          <div class="header-left">
            <button
              class="ed-btn-icon dark"
              type="button"
              aria-label="Volver"
              @click=${() => this._router.navigate('/')}
            >
              ${ICONS.back()}
            </button>
            <h1 class="title-md truncate">${this.group.name}</h1>
          </div>

          <div class="header-actions">
            <button
              class="ed-btn-icon sm ${this.isRefreshing ? 'spinning' : ''}"
              type="button"
              aria-label="Actualizar grupo"
              @click=${this.handleManualRefresh}
            >
              ${ICONS.refresh()}
            </button>
            <button
              class="ed-btn-icon sm"
              type="button"
              aria-label="Editar grupo"
              @click=${this.openEditGroupSheet}
            >
              ${ICONS.edit()}
            </button>
            <button
              class="ed-btn-icon sm"
              type="button"
              aria-label="Compartir grupo"
              @click=${this.shareGroup}
            >
              ${ICONS.share()}
            </button>
            <button
              class="ed-btn-primary sm desktop-add-btn"
              type="button"
              ?disabled=${!canAddExpense}
              @click=${() => this.presentExpenseModal()}
            >
              <span style="width:15px;height:15px;display:flex;">${ICONS.plus()}</span>
              <span>Agregar gasto</span>
            </button>
          </div>
        </header>

        <main class="page-main with-bottom-nav group-layout">
          <div class="group-pane pane-expenses ${this.activeTab === 'expenses' ? 'is-active' : ''}">
            ${this.renderExpensesTab()}
          </div>
          <div class="group-right-stack">
            <div class="group-pane pane-debts ${this.activeTab === 'debts' ? 'is-active' : ''}">
              ${this.renderDebtsTab()}
            </div>
            <div class="group-pane pane-people ${this.activeTab === 'people' ? 'is-active' : ''}">
              ${this.renderPeopleTab()}
            </div>
          </div>
        </main>

        <button
          type="button"
          class="ed-fab"
          aria-label=${this.activeTab === 'people' ? 'Agregar persona' : 'Agregar gasto'}
          ?disabled=${this.activeTab !== 'people' && !canAddExpense}
          @click=${() => {
            if (this.activeTab === 'people') {
              this.presentPersonModal();
            } else {
              this.presentExpenseModal();
            }
          }}
        >
          ${ICONS.plus()}
        </button>

        <nav class="ed-tab-bar" aria-label="Navegación de grupo">
          <button
            type="button"
            class="ed-tab-btn ${this.activeTab === 'expenses' ? 'active' : ''}"
            @click=${() => { this.activeTab = 'expenses'; }}
          >
            ${ICONS.receipt()}
            <span>Gastos</span>
          </button>
          <button
            type="button"
            class="ed-tab-btn ${this.activeTab === 'debts' ? 'active' : ''}"
            @click=${() => { this.activeTab = 'debts'; }}
          >
            ${ICONS.arrows()}
            <span>Deudas</span>
          </button>
          <button
            type="button"
            class="ed-tab-btn ${this.activeTab === 'people' ? 'active' : ''}"
            @click=${() => { this.activeTab = 'people'; }}
          >
            ${ICONS.users()}
            <span>Personas</span>
          </button>
        </nav>

        ${this.showEditGroupSheet ? this.renderEditGroupSheet() : ''}
      </div>
    `;
  }

  renderExpensesTab() {
    const people = this.group.people || [];
    const expenses = this.group.expenses || [];
    const groupCurrencies = this.getGroupUsedCurrencies();
    const currencies = Object.keys(this.totalsByCurrency);
    const defaultCurr = normalizeCurrency(this.group.default_currency || 'ARS');
    const consolidatedFilteredTotal = this.getConsolidatedFilteredTotal(defaultCurr);
    const isConsolidatedBreakdown = this.activeSummaryCurrency === 'ALL_CONSOLIDATED' && currencies.length > 1 && consolidatedFilteredTotal !== null;
    const primaryCurr = !isConsolidatedBreakdown && this.activeSummaryCurrency && this.totalsByCurrency[this.activeSummaryCurrency]
      ? this.activeSummaryCurrency
      : (this.totalsByCurrency[defaultCurr] ? defaultCurr : (currencies[0] || defaultCurr));
    const secondaryCurrencies = currencies.filter(c => c !== primaryCurr);
    const breakdown = this.getCategoryBreakdown(isConsolidatedBreakdown ? 'ALL_CONSOLIDATED' : primaryCurr);
    const grouped = this.getGroupedExpenses();

    return html`
      <article class="ed-card ed-summary-card ${breakdown.length > 0 ? 'has-breakdown' : ''} animate-in">
        <div class="summary-top">
          <div>
            <p class="label-sm text-muted" style="margin:0 0 2px;">
              ${this.expenseFilter === 'all' && this.currencyFilter === 'all' ? 'Total del grupo' : 'Total filtrado'}
            </p>
            <p class="display-amount">
              ${isConsolidatedBreakdown
                ? `≈ ${formatMoney(consolidatedFilteredTotal, defaultCurr)}`
                : formatMoney(this.totalsByCurrency[primaryCurr] || 0, primaryCurr)}
            </p>
            ${!isConsolidatedBreakdown && secondaryCurrencies.length > 0
              ? html`
                <div class="secondary-totals">
                  ${secondaryCurrencies.map(curr => html`
                    <button
                      type="button"
                      class="label-md text-primary tabular-nums"
                      @click=${() => { this.activeSummaryCurrency = curr; }}
                    >
                      + ${formatMoney(this.totalsByCurrency[curr], curr)}
                    </button>
                  `)}
                </div>
              `
              : ''}
            ${currencies.length > 1 && consolidatedFilteredTotal !== null && !isConsolidatedBreakdown
              ? html`
                <button
                  type="button"
                  class="unified-total-pill"
                  @click=${() => { this.activeSummaryCurrency = 'ALL_CONSOLIDATED'; }}
                >
                  Total unificado ≈ ${formatMoney(consolidatedFilteredTotal, defaultCurr)}
                </button>
              `
              : ''}
          </div>
          <span class="ed-badge primary">
            ${people.length === 1 ? '1 amigo' : `${people.length} amigos`}
          </span>
        </div>

        ${breakdown.length > 0
          ? html`
            <div class="category-breakdown">
              ${currencies.length > 1
                ? html`
                  <div class="breakdown-header">
                    <span class="label-sm text-muted">Desglose por categoría</span>
                    <div style="display:flex; gap:4px; flex-wrap:wrap; justify-content:flex-end;">
                      ${consolidatedFilteredTotal !== null
                        ? html`
                          <button
                            type="button"
                            class="ed-chip sm ${isConsolidatedBreakdown ? 'active-soft' : ''}"
                            @click=${() => { this.activeSummaryCurrency = 'ALL_CONSOLIDATED'; }}
                          >
                            Todas (${defaultCurr})
                          </button>
                        `
                        : ''}
                      ${currencies.map(c => html`
                        <button
                          type="button"
                          class="ed-chip sm ${!isConsolidatedBreakdown && c === primaryCurr ? 'active-soft' : ''}"
                          @click=${() => { this.activeSummaryCurrency = c; }}
                        >
                          ${c}
                        </button>
                      `)}
                    </div>
                  </div>
                `
                : ''}
              <div class="ed-bar-track" role="img" aria-label="Desglose de gastos por categoría">
                ${breakdown.map(cat => html`
                  <div class="ed-bar-fill" style="width:${Math.max(cat.percent, 3)}%; background:${cat.barColor};"></div>
                `)}
              </div>
              <div class="breakdown-grid">
                ${breakdown.map(cat => html`
                  <div class="breakdown-item">
                    <div class="breakdown-label">
                      <span class="dot" style="background:${cat.barColor};"></span>
                      <span class="body-sm text-muted truncate">${cat.label}</span>
                    </div>
                    <span class="label-sm tabular-nums">${cat.percent}%</span>
                  </div>
                `)}
              </div>
            </div>
          `
          : ''}
      </article>

      ${(groupCurrencies.length > 1) || (people.length > 0 && expenses.length > 0)
        ? html`
          <div class="filters-bar">
            ${groupCurrencies.length > 1
              ? html`
                <div class="scroll-row" role="group" aria-label="Filtrar por moneda">
                  <button
                    type="button"
                    class="ed-chip sm ${this.currencyFilter === 'all' ? 'active-soft' : ''}"
                    @click=${() => this.setCurrencyFilter('all')}
                  >
                    Todas las monedas
                  </button>
                  ${groupCurrencies.map(curr => html`
                    <button
                      type="button"
                      class="ed-chip sm ${this.currencyFilter === curr ? 'active-soft' : ''}"
                      @click=${() => this.setCurrencyFilter(curr)}
                    >
                      ${CURRENCY_LIST.find(c => c.code === curr)?.shortLabel || curr}
                    </button>
                  `)}
                </div>
              `
              : ''}

            ${people.length > 0 && expenses.length > 0
              ? html`
                <div class="scroll-row" role="group" aria-label="Filtrar por persona">
                  <button
                    type="button"
                    class="ed-chip ${this.expenseFilter === 'all' ? 'active' : ''}"
                    @click=${() => this.setExpenseFilter('all')}
                  >
                    Todos
                  </button>
                  ${people.map(person => html`
                    <button
                      type="button"
                      class="ed-chip ${String(this.expenseFilter) === String(person.id) ? 'active' : ''}"
                      @click=${() => this.setExpenseFilter(person.id)}
                    >
                      ${person.name}
                    </button>
                  `)}
                </div>
              `
              : ''}
          </div>
        `
        : ''}

      ${expenses.length === 0
        ? html`
          <div class="ed-card">
            <div class="ed-empty">
              <div class="ed-empty-icon">${ICONS.receipt()}</div>
              <h3 class="title-md">Sin gastos todavía</h3>
              <p>
                ${people.length === 0
                  ? 'Primero agregá a las personas del grupo desde la pestaña Personas.'
                  : 'Tocá el botón + para registrar el primer gasto compartido.'}
              </p>
              ${people.length === 0
                ? html`<button type="button" class="ed-btn-primary sm" @click=${() => { this.activeTab = 'people'; }}>Ir a Personas</button>`
                : ''}
            </div>
          </div>
        `
        : this.filteredExpenses.length === 0
          ? html`
            <div class="ed-card-muted" style="text-align:center;">
              <p class="body-md text-muted" style="margin:0;">No hay gastos registrados para los filtros seleccionados.</p>
            </div>
          `
          : html`
            <section style="display:flex; flex-direction:column; gap:16px;" aria-label="Lista de gastos">
              ${grouped.map(([dateKey, items]) => html`
                <div class="date-group">
                  <h2 class="title-md date-group-title">${formatDateGroupLabel(dateKey)}</h2>
                  <div class="ed-list-card">
                    ${items.map(expense => this.renderExpenseRow(expense, defaultCurr))}
                  </div>
                </div>
              `)}
            </section>
          `}
    `;
  }

  renderExpenseRow(expense, defaultCurr) {
    const cat = getCategory(expense.category);
    const curr = normalizeCurrency(expense.currency);
    const isAltCurrency = curr !== defaultCurr;
    const rate = Number(expense.exchange_rate);
    const converted = isAltCurrency && rate > 0 ? roundMoney(Number(expense.amount || 0) * rate) : null;
    const splitCount = Array.isArray(expense.splits) && expense.splits.length > 0
      ? expense.splits.length
      : (this.group.people || []).length;
    const splitLabel = expense.split_type === 'exact'
      ? 'Montos desiguales'
      : (splitCount === 1 ? '1 persona' : `${splitCount} personas`);

    return html`
      <div
        class="ed-list-row clickable"
        role="button"
        tabindex="0"
        @click=${() => this.presentExpenseModal(expense)}
        @keydown=${(e) => { if (e.key === 'Enter' || e.key === ' ') this.presentExpenseModal(expense); }}
      >
        <div class="expense-row-main">
          <div class="ed-cat-icon tone-${cat.tone}">${cat.icon()}</div>
          <div class="expense-row-text">
            <p class="expense-row-title truncate">${expense.description}</p>
            <p class="expense-row-sub">Pagó ${expense.pagador} · ${splitLabel}</p>
          </div>
        </div>
        <div class="expense-row-right">
          <span class="expense-amount ${isAltCurrency ? 'alt-currency' : ''}">
            ${formatMoney(expense.amount, curr)}
          </span>
          ${converted !== null
            ? html`<span class="expense-converted" title="1 ${curr} = ${formatRate(rate)} ${defaultCurr}">≈ ${formatMoney(converted, defaultCurr)}</span>`
            : ''}
        </div>
      </div>
    `;
  }

  renderDebtsTab() {
    const debts = this.group.debts || [];
    const people = this.group.people || [];
    const totalCount = debts.length;
    const paidCount = debts.filter(d => d.is_paid).length;
    const progressPct = totalCount > 0 ? Math.round((paidCount / totalCount) * 100) : 100;

    const defaultCurr = normalizeCurrency(this.group.default_currency || 'ARS');
    const settlementMode = this.group.settlement_mode === 'consolidated' ? 'consolidated' : 'per_currency';
    const usedCurrencies = this.getGroupUsedCurrencies();
    const showModeToggle = usedCurrencies.length > 1 || settlementMode === 'consolidated';

    const balancesByCurrency = this.getComputedBalancesByCurrency();
    const balanceCurrencies = Object.keys(balancesByCurrency);
    const activeCurr = settlementMode === 'consolidated'
      ? defaultCurr
      : (this.activeBalanceCurrency && balancesByCurrency[this.activeBalanceCurrency]
          ? this.activeBalanceCurrency
          : (balanceCurrencies[0] || defaultCurr));
    const currentBalances = balancesByCurrency[activeCurr] || [];

    const debtsByCurrency = new Map();
    for (const d of debts) {
      const curr = normalizeCurrency(d.currency);
      if (!debtsByCurrency.has(curr)) debtsByCurrency.set(curr, []);
      debtsByCurrency.get(curr).push(d);
    }
    const debtCurrencyEntries = Array.from(debtsByCurrency.entries());

    return html`
      ${showModeToggle
        ? html`
          <div class="ed-segmented animate-in" role="tablist" aria-label="Modo de liquidación">
            <button
              type="button"
              role="tab"
              aria-selected=${settlementMode === 'per_currency'}
              class="${settlementMode === 'per_currency' ? 'active' : ''}"
              ?disabled=${this.isUpdatingSettlementMode}
              @click=${() => this.handleSettlementModeChange('per_currency')}
            >
              Por moneda
            </button>
            <button
              type="button"
              role="tab"
              aria-selected=${settlementMode === 'consolidated'}
              class="${settlementMode === 'consolidated' ? 'active' : ''}"
              ?disabled=${this.isUpdatingSettlementMode}
              @click=${() => this.handleSettlementModeChange('consolidated')}
            >
              Todo en ${defaultCurr}
            </button>
          </div>
        `
        : ''}

      <article class="ed-card animate-in">
        <div class="summary-top" style="align-items:center;">
          <div>
            <p class="label-sm text-muted" style="margin:0 0 2px;">Estado del grupo</p>
            <h2 class="headline-md tabular-nums">
              ${totalCount === 0
                ? 'Todo saldado'
                : `${paidCount} de ${totalCount} ${totalCount === 1 ? 'pago saldado' : 'pagos saldados'}`}
            </h2>
          </div>
          <span class="ed-badge success tabular-nums">${progressPct}%</span>
        </div>

        <div class="ed-bar-track" role="progressbar" aria-valuenow="${progressPct}" aria-valuemin="0" aria-valuemax="100">
          <div class="ed-bar-fill" style="width:${progressPct}%; background:var(--ed-secondary); border-radius:9999px;"></div>
        </div>

        ${settlementMode === 'consolidated' && usedCurrencies.length > 1
          ? html`
            <p class="mode-note">
              Deudas consolidadas en <strong>${defaultCurr}</strong> usando la cotización guardada en cada gasto.
            </p>
          `
          : ''}

        ${currentBalances.length > 0
          ? html`
            ${settlementMode === 'per_currency' && balanceCurrencies.length > 1
              ? html`
                <div class="scroll-row" style="padding-top:4px;">
                  ${balanceCurrencies.map(curr => html`
                    <button
                      type="button"
                      class="ed-chip sm ${curr === activeCurr ? 'active-soft' : ''}"
                      @click=${() => { this.activeBalanceCurrency = curr; }}
                    >
                      ${curr}
                    </button>
                  `)}
                </div>
              `
              : ''}
            <div class="balances-grid">
              ${currentBalances.map(entry => {
                const bal = Number(entry.balance) || 0;
                const cls = bal > 0.01 ? 'positive' : (bal < -0.01 ? 'negative' : 'even');
                const prefix = bal > 0.01 ? '+ ' : '';
                return html`
                  <div class="balance-tile ${cls}">
                    <span class="truncate">${entry.name}</span>
                    <span class="balance-val tabular-nums">${prefix}${formatMoney(bal, activeCurr)}</span>
                  </div>
                `;
              })}
            </div>
          `
          : ''}
      </article>

      ${debts.length === 0
        ? html`
          <div class="ed-card">
            <div class="ed-empty">
              <div class="ed-empty-icon" style="color:var(--ed-secondary);">${ICONS.check()}</div>
              <h3 class="title-md">¡Cuentas en orden!</h3>
              <p>No hay deudas pendientes entre los integrantes del grupo.</p>
            </div>
          </div>
        `
        : settlementMode === 'per_currency' && debtCurrencyEntries.length > 1
          ? html`
            <section style="display:flex; flex-direction:column; gap:18px;" aria-label="Transferencias agrupadas por moneda">
              ${debtCurrencyEntries.map(([curr, currDebts]) => {
                const currPending = currDebts.filter(d => !d.is_paid);
                const currSettled = currDebts.filter(d => d.is_paid);
                const currInfo = CURRENCY_LIST.find(c => c.code === curr);
                const statusLabel = currPending.length === 0
                  ? 'Todo saldado'
                  : (currPending.length === 1 ? '1 pendiente' : `${currPending.length} pendientes`);

                return html`
                  <div class="currency-group-block">
                    <div class="currency-group-header">
                      <h2 class="title-md">${CURRENCY_NAMES[curr] || curr} · ${currInfo?.prefix || curr}</h2>
                      <span class="label-sm ${currPending.length === 0 ? 'text-secondary' : 'text-muted'}">${statusLabel}</span>
                    </div>
                    ${currPending.map(debt => this.renderPendingDebtCard(debt, people))}
                    ${currSettled.map(debt => this.renderSettledDebtCard(debt, people))}
                  </div>
                `;
              })}
            </section>
          `
          : html`
            <section style="display:flex; flex-direction:column; gap:10px;" aria-labelledby="transferencias-heading">
              <h2 id="transferencias-heading" class="title-md" style="padding:0 4px;">
                ${settlementMode === 'consolidated' ? `Transferencias en ${defaultCurr}` : 'Transferencias sugeridas'}
              </h2>
              ${debts.filter(d => !d.is_paid).map(debt => this.renderPendingDebtCard(debt, people))}
              ${debts.filter(d => d.is_paid).map(debt => this.renderSettledDebtCard(debt, people))}
            </section>
          `}
    `;
  }

  renderPendingDebtCard(debt, people) {
    const fromPerson = people.find(p => Number(p.id) === Number(debt.from_person_id));
    const toPerson = people.find(p => Number(p.id) === Number(debt.to_person_id));
    return html`
      <article class="ed-card tight animate-in">
        <div class="debt-card-top">
          <div class="debt-card-left">
            <div class="avatar-stack" aria-hidden="true">
              <span class="ed-avatar md debtor">${getInitials(fromPerson?.name)}</span>
              <span class="ed-avatar md creditor">${getInitials(toPerson?.name)}</span>
            </div>
            <div style="min-width:0;">
              <p class="label-lg" style="margin:0;">${fromPerson?.name || 'N/A'} le debe a ${toPerson?.name || 'N/A'}</p>
              <p class="body-sm text-muted" style="margin:2px 0 0;">Pago pendiente</p>
            </div>
          </div>
          <span class="title-md tabular-nums" style="flex-shrink:0;">
            ${formatMoney(debt.amount, debt.currency)}
          </span>
        </div>
        <div class="debt-card-actions">
          <button
            type="button"
            class="ed-btn-primary sm"
            @click=${() => this.handleToggleDebt(debt)}
          >
            <span style="width:14px;height:14px;display:flex;">${ICONS.check()}</span>
            <span>Marcar pagada</span>
          </button>
        </div>
      </article>
    `;
  }

  renderSettledDebtCard(debt, people) {
    const fromPerson = people.find(p => Number(p.id) === Number(debt.from_person_id));
    const toPerson = people.find(p => Number(p.id) === Number(debt.to_person_id));
    return html`
      <article class="debt-settled">
        <div class="debt-card-left">
          <div class="avatar-stack" aria-hidden="true">
            <span class="ed-avatar md settled">${getInitials(fromPerson?.name)}</span>
            <span class="ed-avatar md settled">${getInitials(toPerson?.name)}</span>
          </div>
          <div style="min-width:0;">
            <p class="body-md strike" style="margin:0;">${fromPerson?.name || 'N/A'} le debe a ${toPerson?.name || 'N/A'}</p>
            <p class="label-sm text-secondary" style="margin:2px 0 0;">Pagada</p>
          </div>
        </div>
        <div style="display:flex; align-items:center; gap:8px; flex-shrink:0;">
          <span class="body-md strike tabular-nums">${formatMoney(debt.amount, debt.currency)}</span>
          <button
            type="button"
            class="ed-btn-icon sm"
            title="Marcar como pendiente"
            aria-label="Deshacer pago"
            @click=${() => this.handleToggleDebt(debt)}
          >
            ${ICONS.refresh()}
          </button>
        </div>
      </article>
    `;
  }

  renderPeopleTab() {
    const people = this.group.people || [];

    return html`
      <article class="ed-card ed-summary-card ${breakdown.length > 0 ? 'has-breakdown' : ''} animate-in">
        <div style="display:flex; align-items:center; justify-content:space-between; gap:8px;">
          <div>
            <p class="label-sm text-muted" style="margin:0 0 2px;">Código de invitación</p>
            <h2 class="title-md">Sumar amigos al grupo</h2>
          </div>
          <span class="ed-badge primary">${normalizeCurrency(this.group.default_currency)}</span>
        </div>

        <div class="invite-box">
          <span class="mono-code truncate" style="color:var(--ed-on-surface);">${this._uuid}</span>
          <button type="button" class="ed-btn-secondary sm" @click=${this.copyGroupCode}>
            <span style="width:14px;height:14px;display:flex;">${ICONS.copy()}</span>
            <span>Copiar</span>
          </button>
        </div>
      </article>

      <section style="display:flex; flex-direction:column; gap:10px;" aria-label="Integrantes del grupo">
        <div style="display:flex; align-items:center; justify-content:space-between; gap:8px; padding:0 4px;">
          <div style="display:flex; align-items:baseline; gap:8px;">
            <h2 class="title-md">Integrantes</h2>
            <span class="label-sm text-muted">${people.length === 1 ? '1 persona' : `${people.length} personas`}</span>
          </div>
          <button
            type="button"
            class="ed-btn-secondary sm desktop-add-person-btn"
            @click=${() => this.presentPersonModal()}
          >
            <span style="width:14px;height:14px;display:flex;">${ICONS.plus()}</span>
            <span>Persona</span>
          </button>
        </div>

        ${people.length === 0
          ? html`
            <div class="ed-card">
              <div class="ed-empty">
                <div class="ed-empty-icon">${ICONS.users()}</div>
                <h3 class="title-md">No hay personas aún</h3>
                <p>Tocá el botón + para agregar al primer integrante de la bitácora.</p>
              </div>
            </div>
          `
          : html`
            <div class="ed-list-card">
              ${people.map((person, idx) => {
                const totals = this.getPersonTotals(person.id);
                const entries = Object.entries(totals);
                const paidText = entries.length > 0
                  ? `Pagó ${entries.map(([c, a]) => formatMoney(a, c)).join(' · ')}`
                  : 'Sin gastos pagados';

                return html`
                  <div class="ed-list-row">
                    <div class="person-row-left">
                      <span class="ed-avatar md tone-${idx % 4}" style="box-shadow:none;">${getInitials(person.name)}</span>
                      <div style="min-width:0;">
                        <p class="label-lg truncate" style="margin:0;">${person.name}</p>
                        <p class="body-sm text-muted tabular-nums" style="margin:2px 0 0;">${paidText}</p>
                      </div>
                    </div>
                    <div class="person-actions">
                      <button
                        type="button"
                        class="ed-btn-icon sm"
                        aria-label="Editar ${person.name}"
                        @click=${() => this.editPerson(person)}
                      >
                        ${ICONS.edit()}
                      </button>
                      <button
                        type="button"
                        class="ed-btn-icon sm danger"
                        aria-label="Eliminar ${person.name}"
                        @click=${() => this.confirmDelete('person', person.id)}
                      >
                        ${ICONS.trash()}
                      </button>
                    </div>
                  </div>
                `;
              })}
            </div>
          `}
      </section>
    `;
  }

  renderEditGroupSheet() {
    return html`
      <div class="sheet-backdrop" @click=${(e) => { if (e.target === e.currentTarget) this.showEditGroupSheet = false; }}>
        <div class="sheet-card animate-in" role="dialog" aria-modal="true" aria-label="Editar grupo">
          <div style="display:flex; align-items:center; justify-content:space-between;">
            <h2 class="title-md">Editar grupo</h2>
            <button type="button" class="ed-btn-icon sm" aria-label="Cerrar" @click=${() => { this.showEditGroupSheet = false; }}>
              ${ICONS.close()}
            </button>
          </div>

          <label class="field">
            <span class="label-md text-muted">Nombre del grupo</span>
            <input
              class="ed-input"
              type="text"
              .value=${this.editGroupNameDraft}
              @input=${(e) => { this.editGroupNameDraft = e.target.value; }}
            />
          </label>

          <div class="field">
            <span class="label-md text-muted">Moneda principal</span>
            <div style="display:flex; flex-wrap:wrap; gap:6px;">
              ${CURRENCY_LIST.map(curr => html`
                <button
                  type="button"
                  class="ed-chip sm ${this.editGroupCurrencyDraft === curr.code ? 'active' : ''}"
                  @click=${() => { this.editGroupCurrencyDraft = curr.code; }}
                >
                  ${curr.shortLabel}
                </button>
              `)}
            </div>
          </div>

          <div class="field">
            <span class="label-md text-muted">Modo de liquidación de deudas</span>
            <div class="ed-segmented" role="tablist" aria-label="Modo de liquidación">
              <button
                type="button"
                class="${this.editGroupModeDraft === 'per_currency' ? 'active' : ''}"
                @click=${() => { this.editGroupModeDraft = 'per_currency'; }}
              >
                Por moneda
              </button>
              <button
                type="button"
                class="${this.editGroupModeDraft === 'consolidated' ? 'active' : ''}"
                @click=${() => { this.editGroupModeDraft = 'consolidated'; }}
              >
                Todo en ${this.editGroupCurrencyDraft}
              </button>
            </div>
          </div>

          <div style="display:flex; gap:8px; padding-top:4px;">
            <button type="button" class="ed-btn-secondary full" @click=${() => { this.showEditGroupSheet = false; }}>
              Cancelar
            </button>
            <button type="button" class="ed-btn-primary full" @click=${this.saveGroupEdits}>
              Guardar
            </button>
          </div>
        </div>
      </div>
    `;
  }

  setExpenseFilter(value) {
    this.expenseFilter = value;
    this.filterAndCalculateExpenses();
  }

  setCurrencyFilter(value) {
    this.currencyFilter = value;
    if (value !== 'all') {
      this.activeSummaryCurrency = value;
    }
    this.filterAndCalculateExpenses();
  }

  async handleSettlementModeChange(nextMode) {
    const currentMode = this.group?.settlement_mode === 'consolidated' ? 'consolidated' : 'per_currency';
    if (currentMode === nextMode || this.isUpdatingSettlementMode) return;

    this.isUpdatingSettlementMode = true;
    try {
      const response = await fetch(`/api/groups/${this._uuid}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ settlement_mode: nextMode })
      });
      if (!response.ok) {
        const err = await response.json().catch(() => ({ error: 'No se pudo cambiar el modo de liquidación.' }));
        throw new Error(err.error || 'No se pudo cambiar el modo de liquidación.');
      }
      await this.fetchGroupDetails();
      this.presentToast(
        nextMode === 'consolidated'
          ? `Deudas consolidadas en ${normalizeCurrency(this.group.default_currency)}.`
          : 'Deudas separadas por moneda.',
        'success'
      );
    } catch (error) {
      this.presentToast(error.message, 'danger');
    } finally {
      this.isUpdatingSettlementMode = false;
    }
  }

  openEditGroupSheet() {
    this.editGroupNameDraft = this.group.name;
    this.editGroupCurrencyDraft = normalizeCurrency(this.group.default_currency || 'ARS');
    this.editGroupModeDraft = this.group.settlement_mode === 'consolidated' ? 'consolidated' : 'per_currency';
    this.showEditGroupSheet = true;
  }

  async saveGroupEdits() {
    const newName = this.editGroupNameDraft.trim();
    const newCurrency = normalizeCurrency(this.editGroupCurrencyDraft);
    const newMode = this.editGroupModeDraft === 'consolidated' ? 'consolidated' : 'per_currency';
    if (!newName) {
      this.presentToast('El nombre del grupo no puede estar vacío.', 'warning');
      return;
    }

    const oldCurrency = normalizeCurrency(this.group.default_currency || 'ARS');
    const oldMode = this.group.settlement_mode === 'consolidated' ? 'consolidated' : 'per_currency';
    if (newName === this.group.name && newCurrency === oldCurrency && newMode === oldMode) {
      this.showEditGroupSheet = false;
      return;
    }

    const originalGroup = JSON.parse(JSON.stringify(this.group));
    this.group = { ...this.group, name: newName, default_currency: newCurrency, settlement_mode: newMode };
    this.updateRecentGroupName(this._uuid, newName);
    this.showEditGroupSheet = false;

    await updateGroupInCache(this._uuid, this.group);

    const endpoint = await getPushSubscriptionEndpoint();
    const headers = { 'Content-Type': 'application/json' };
    if (endpoint) headers['X-Client-Endpoint'] = endpoint;

    const response = await fetch(`/api/groups/${this._uuid}`, {
      method: 'PUT',
      headers,
      body: JSON.stringify({ name: newName, default_currency: newCurrency, settlement_mode: newMode })
    });

    if (response.status === 202) {
      this.presentToast('Sin conexión. El cambio se sincronizará más tarde.');
    } else if (!response.ok) {
      const errorData = await response.json().catch(() => ({ error: 'No se pudo actualizar el grupo.' }));
      this.presentToast(errorData.error, 'danger');
      this.group = originalGroup;
      this.updateRecentGroupName(this._uuid, originalGroup.name);
      await updateGroupInCache(this._uuid, originalGroup);
    } else {
      this.presentToast('Grupo actualizado correctamente.', 'success');
      await this.fetchGroupDetails();
    }
  }

  async presentPersonModal() {
    const modal = document.createElement('ion-modal');
    modal.component = 'add-person-view';
    modal.componentProps = { _uuid: this._uuid };
    document.body.appendChild(modal);
    await modal.present();

    const { data, role } = await modal.onWillDismiss();
    if (role === 'confirm' && data) {
      this.handleAddPerson(data);
    }
  }

  async presentExpenseModal(expense = null) {
    if ((this.group.people || []).length === 0) {
      this.presentToast('Debes agregar al menos una persona al grupo para poder agregar gastos.', 'warning');
      return;
    }
    const modal = document.createElement('ion-modal');
    modal.classList.add('expense-modal');
    modal.component = expense ? 'edit-expense-view' : 'add-expense-view';
    modal.componentProps = {
      _uuid: this._uuid,
      people: this.group.people,
      defaultCurrency: normalizeCurrency(this.group.default_currency || 'ARS'),
      expense
    };
    document.body.appendChild(modal);
    await modal.present();

    const { data, role } = await modal.onWillDismiss();
    if (role === 'confirm' && data) {
      if (expense) {
        this.handleEditExpense(data);
      } else {
        this.handleAddExpense(data);
      }
    } else if (role === 'delete' && expense) {
      this.confirmDelete('expense', expense.id);
    }
  }

  async handleToggleDebt(debt) {
    const originalIsPaid = debt.is_paid;
    this.group = {
      ...this.group,
      debts: this.group.debts.map(d => (d.id === debt.id ? { ...d, is_paid: !originalIsPaid } : d))
    };

    try {
      const response = await fetch(`/api/debts/${debt.id}/toggle`, { method: 'PATCH' });
      if (!response.ok) throw new Error('Error al actualizar la deuda');
      await this.fetchGroupDetails();
    } catch (error) {
      this.group = {
        ...this.group,
        debts: this.group.debts.map(d => (d.id === debt.id ? { ...d, is_paid: originalIsPaid } : d))
      };
      this.presentToast('No se pudo actualizar el estado de la deuda. Intenta de nuevo.', 'danger');
    }
  }

  updateRecentGroupName(uuid, newName) {
    try {
      const recentGroups = JSON.parse(localStorage.getItem(RECENT_GROUPS_KEY)) || [];
      const groupIndex = recentGroups.findIndex(g => g.uuid === uuid);
      if (groupIndex > -1 && recentGroups[groupIndex].name !== newName) {
        recentGroups[groupIndex].name = newName;
        localStorage.setItem(RECENT_GROUPS_KEY, JSON.stringify(recentGroups));
      }
    } catch (e) {
      console.error('Could not update recent group name in local storage', e);
    }
  }

  async handleAddPerson(personData) {
    const tempId = `temp-${Date.now()}`;
    const originalGroup = JSON.parse(JSON.stringify(this.group));
    this.group = {
      ...this.group,
      people: [...this.group.people, { id: tempId, name: personData.name }]
    };

    await updateGroupInCache(this._uuid, this.group);

    const endpoint = await getPushSubscriptionEndpoint();
    const headers = { 'Content-Type': 'application/json' };
    if (endpoint) headers['X-Client-Endpoint'] = endpoint;

    const response = await fetch(`/api/groups/${this._uuid}/people`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ name: personData.name }),
    });

    if (response.status === 202) {
      this.presentToast('Sin conexión. Tu cambio se sincronizará más tarde.');
    } else if (!response.ok) {
      const errorData = await response.json().catch(() => ({ error: 'No se pudo agregar la persona.' }));
      this.presentToast(errorData.error, 'danger');
      this.group = originalGroup;
      await updateGroupInCache(this._uuid, originalGroup);
    } else {
      this.presentToast('Persona agregada correctamente.', 'success');
      await this.fetchGroupDetails();
    }
  }

  async handleAddExpense(expenseData) {
    const tempId = `temp-${Date.now()}`;
    const pagador = this.group.people.find(p => Number(p.id) === Number(expenseData.person_id))?.name || 'N/A';
    const newExpense = { ...expenseData, id: tempId, pagador };

    const originalGroup = JSON.parse(JSON.stringify(this.group));
    this.group = {
      ...this.group,
      expenses: [newExpense, ...this.group.expenses]
    };
    this.filterAndCalculateExpenses();

    await updateGroupInCache(this._uuid, this.group);

    const endpoint = await getPushSubscriptionEndpoint();
    const headers = { 'Content-Type': 'application/json' };
    if (endpoint) headers['X-Client-Endpoint'] = endpoint;

    const response = await fetch(`/api/groups/${this._uuid}/expenses`, {
      method: 'POST',
      headers,
      body: JSON.stringify(expenseData),
    });

    if (response.status === 202) {
      this.presentToast('Sin conexión. Tu gasto se sincronizará más tarde.');
    } else if (!response.ok) {
      const errorData = await response.json().catch(() => ({ error: 'No se pudo agregar el gasto.' }));
      this.presentToast(errorData.error, 'danger');
      this.group = originalGroup;
      this.filterAndCalculateExpenses();
      await updateGroupInCache(this._uuid, originalGroup);
    } else {
      this.presentToast('Gasto agregado correctamente.', 'success');
      await this.fetchGroupDetails();
    }
  }

  async handleEditExpense(expenseData) {
    const originalGroup = JSON.parse(JSON.stringify(this.group));
    const expenseIndex = this.group.expenses.findIndex(e => Number(e.id) === Number(expenseData.id));
    if (expenseIndex === -1) return;

    const pagador = this.group.people.find(p => Number(p.id) === Number(expenseData.person_id))?.name || 'N/A';
    const nextExpenses = [...this.group.expenses];
    nextExpenses[expenseIndex] = { ...nextExpenses[expenseIndex], ...expenseData, pagador };
    this.group = { ...this.group, expenses: nextExpenses };
    this.filterAndCalculateExpenses();

    await updateGroupInCache(this._uuid, this.group);

    const endpoint = await getPushSubscriptionEndpoint();
    const headers = { 'Content-Type': 'application/json' };
    if (endpoint) headers['X-Client-Endpoint'] = endpoint;

    const response = await fetch(`/api/groups/${this._uuid}/expenses/${expenseData.id}`, {
      method: 'PUT',
      headers,
      body: JSON.stringify(expenseData),
    });

    if (response.status === 202) {
      this.presentToast('Sin conexión. Tu cambio se sincronizará más tarde.');
    } else if (!response.ok) {
      const errorData = await response.json().catch(() => ({ error: 'No se pudo actualizar el gasto.' }));
      this.presentToast(errorData.error, 'danger');
      this.group = originalGroup;
      this.filterAndCalculateExpenses();
      await updateGroupInCache(this._uuid, originalGroup);
    } else {
      this.presentToast('Gasto actualizado correctamente.', 'success');
      await this.fetchGroupDetails();
    }
  }

  async editPerson(person) {
    const modal = document.createElement('ion-modal');
    modal.component = 'edit-person-view';
    modal.componentProps = { person };
    document.body.appendChild(modal);
    await modal.present();

    const { data, role } = await modal.onWillDismiss();
    if (role === 'confirm' && data) {
      this.handleEditPerson(data);
    }
  }

  async handleEditPerson(personData) {
    const { id, name } = personData;
    const originalGroup = JSON.parse(JSON.stringify(this.group));
    const personIndex = this.group.people.findIndex(p => Number(p.id) === Number(id));
    if (personIndex === -1 || this.group.people[personIndex].name === name) return;

    const nextPeople = [...this.group.people];
    nextPeople[personIndex] = { ...nextPeople[personIndex], name };
    this.group = { ...this.group, people: nextPeople };

    await updateGroupInCache(this._uuid, this.group);

    const endpoint = await getPushSubscriptionEndpoint();
    const headers = { 'Content-Type': 'application/json' };
    if (endpoint) headers['X-Client-Endpoint'] = endpoint;

    const response = await fetch(`/api/groups/${this._uuid}/people/${id}`, {
      method: 'PUT',
      headers,
      body: JSON.stringify({ name })
    });

    if (response.status === 202) {
      this.presentToast('Sin conexión. Tu cambio se sincronizará más tarde.');
    } else if (!response.ok) {
      const errorData = await response.json().catch(() => ({ error: 'No se pudo actualizar la persona.' }));
      this.presentToast(errorData.error, 'danger');
      this.group = originalGroup;
      await updateGroupInCache(this._uuid, originalGroup);
    } else {
      this.presentToast('Persona actualizada correctamente.', 'success');
      await this.fetchGroupDetails();
    }
  }

  async confirmDelete(type, id) {
    const alert = document.createElement('ion-alert');
    alert.header = 'Confirmar eliminación';
    alert.message = `¿Estás seguro de que quieres eliminar est${type === 'person' ? 'a persona' : 'e gasto'}? Esta acción no se puede deshacer.`;
    alert.buttons = [
      { text: 'Cancelar', role: 'cancel' },
      {
        text: 'Eliminar',
        role: 'destructive',
        handler: () => {
          if (type === 'person') this.deletePerson(id);
          else this.deleteExpense(id);
        }
      }
    ];
    document.body.appendChild(alert);
    await alert.present();
  }

  async deletePerson(personId) {
    const originalGroup = JSON.parse(JSON.stringify(this.group));
    this.group = {
      ...this.group,
      people: this.group.people.filter(p => Number(p.id) !== Number(personId))
    };
    this.filterAndCalculateExpenses();

    await updateGroupInCache(this._uuid, this.group);

    const endpoint = await getPushSubscriptionEndpoint();
    const headers = { 'Content-Type': 'application/json' };
    if (endpoint) headers['X-Client-Endpoint'] = endpoint;

    const response = await fetch(`/api/groups/${this._uuid}/people/${personId}`, { method: 'DELETE', headers });

    if (response.status === 202) {
      this.presentToast('Sin conexión. La eliminación se sincronizará más tarde.');
    } else if (!response.ok) {
      const errorData = await response.json().catch(() => ({ error: 'No se pudo eliminar la persona.' }));
      this.presentToast(errorData.error, 'danger');
      this.group = originalGroup;
      this.filterAndCalculateExpenses();
      await updateGroupInCache(this._uuid, originalGroup);
    } else {
      this.presentToast('Persona eliminada correctamente.', 'success');
      await this.fetchGroupDetails();
    }
  }

  async deleteExpense(expenseId) {
    const originalGroup = JSON.parse(JSON.stringify(this.group));
    this.group = {
      ...this.group,
      expenses: this.group.expenses.filter(e => Number(e.id) !== Number(expenseId))
    };
    this.filterAndCalculateExpenses();

    await updateGroupInCache(this._uuid, this.group);

    const endpoint = await getPushSubscriptionEndpoint();
    const headers = { 'Content-Type': 'application/json' };
    if (endpoint) headers['X-Client-Endpoint'] = endpoint;

    const response = await fetch(`/api/groups/${this._uuid}/expenses/${expenseId}`, { method: 'DELETE', headers });

    if (response.status === 202) {
      this.presentToast('Sin conexión. La eliminación se sincronizará más tarde.');
    } else if (!response.ok) {
      const errorData = await response.json().catch(() => ({ error: 'No se pudo eliminar el gasto.' }));
      this.presentToast(errorData.error, 'danger');
      this.group = originalGroup;
      this.filterAndCalculateExpenses();
      await updateGroupInCache(this._uuid, originalGroup);
    } else {
      this.presentToast('Gasto eliminado correctamente.', 'success');
      await this.fetchGroupDetails();
    }
  }

  async copyGroupCode() {
    if (navigator.clipboard && window.isSecureContext) {
      try {
        await navigator.clipboard.writeText(this._uuid);
        this.presentToast('Código copiado al portapapeles.', 'success');
        return;
      } catch {
        // Fallback manual abajo
      }
    }
    this.showManualCopyAlert('Usa este código para unirte al grupo:', this._uuid);
  }

  async shareGroup() {
    const shareData = {
      title: `Únete a mi grupo: ${this.group.name}`,
      text: `Usa este código para unirte al grupo y dividir gastos: ${this._uuid}`,
      url: `${window.location.origin}?join=${this._uuid}`
    };

    if (navigator.share) {
      try {
        await navigator.share(shareData);
      } catch (error) {
        if (error.name !== 'AbortError') {
          console.error('Error al usar Web Share API:', error);
          this.presentToast('Ocurrió un error al intentar compartir.', 'danger');
        }
      }
    } else if (navigator.clipboard && window.isSecureContext) {
      try {
        await navigator.clipboard.writeText(`${shareData.text}\n${shareData.url}`);
        this.presentToast('¡Enlace de invitación copiado al portapapeles!', 'success');
      } catch (error) {
        console.error('Error al copiar al portapapeles:', error);
        this.showManualCopyAlert(shareData.text, shareData.url);
      }
    } else {
      this.showManualCopyAlert(shareData.text, shareData.url);
    }
  }

  async showManualCopyAlert(text, url) {
    const alert = document.createElement('ion-alert');
    alert.header = 'Comparte este enlace';
    alert.message = 'Copia el siguiente texto y compártelo:';
    alert.inputs = [
      {
        type: 'textarea',
        value: `${text}\n${url}`,
        attributes: {
          readonly: true,
          style: 'height: 100px;'
        }
      }
    ];
    alert.buttons = ['OK'];
    document.body.appendChild(alert);
    await alert.present();
  }

  async presentToast(message, color = 'primary') {
    const toast = document.createElement('ion-toast');
    toast.message = message;
    toast.duration = 2800;
    toast.color = color;
    toast.position = 'top';
    document.body.appendChild(toast);
    await toast.present();
  }
}

customElements.define('group-view', GroupView);
