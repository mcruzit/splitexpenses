import { LitElement, html, css } from 'https://cdn.jsdelivr.net/gh/lit/dist@3/core/lit-core.min.js';
import { editorialStyles } from '../styles/editorial-styles.js';
import { CURRENCY_LIST, ICONS } from '../constants.js';
import { formatMoney, normalizeCurrency } from '../utils.js';
import { getGroupFromCache } from '../cache.js';

const RECENT_GROUPS_KEY = 'gastos_grupos_recientes';

class WelcomeView extends LitElement {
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

      .brand-lockup {
        display: flex;
        align-items: center;
        gap: 11px;
        min-width: 0;
      }

      .brand-mark {
        width: 38px;
        height: 38px;
        flex-shrink: 0;
        display: flex;
        align-items: center;
        justify-content: center;
      }

      .brand-mark svg {
        width: 38px;
        height: 38px;
        display: block;
      }

      .section-heading {
        display: flex;
        align-items: baseline;
        justify-content: space-between;
        border-bottom: 1px solid color-mix(in srgb, var(--ed-outline-variant) 55%, transparent);
        padding-bottom: 8px;
      }

      .groups-stack {
        display: flex;
        flex-direction: column;
        gap: 14px;
      }

      .group-card {
        cursor: pointer;
        transition: transform var(--ed-dur-state) ease-out, box-shadow var(--ed-dur-state) ease-out, border-color var(--ed-dur-state) ease-out;
      }

      .group-card:hover {
        border-color: var(--ed-outline-variant);
        transform: translateY(-1px);
      }

      .group-card:active {
        transform: scale(0.99);
      }

      .group-card-head {
        display: flex;
        align-items: flex-start;
        justify-content: space-between;
        gap: 10px;
      }

      .group-card-identity {
        display: flex;
        align-items: center;
        gap: 12px;
        min-width: 0;
      }

      .group-card-meta {
        margin: 2px 0 0;
        font-size: 12.5px;
        color: var(--ed-on-surface-variant);
      }

      .group-total-strip {
        background: var(--ed-surface-low);
        border-radius: var(--ed-radius-md);
        padding: 10px 14px;
        display: flex;
        align-items: baseline;
        justify-content: space-between;
        gap: 10px;
      }

      .group-total-values {
        text-align: right;
        font-family: var(--ed-font-serif);
        font-size: 18px;
        font-weight: 700;
        color: var(--ed-on-surface);
        font-variant-numeric: tabular-nums;
      }

      .group-card-foot {
        display: flex;
        align-items: center;
        justify-content: space-between;
        padding-top: 2px;
      }

      .quick-actions-grid {
        display: grid;
        grid-template-columns: 1fr 1fr;
        gap: 10px;
      }

      .action-panel {
        background: var(--ed-surface-lowest);
        border-radius: var(--ed-radius-xl);
        padding: 16px;
        border: 1px solid var(--ed-outline-variant);
        box-shadow: var(--ed-shadow);
        display: flex;
        flex-direction: column;
        gap: 14px;
      }

      .action-panel-head {
        display: flex;
        align-items: center;
        justify-content: space-between;
      }

      .currency-pills {
        display: flex;
        flex-wrap: wrap;
        gap: 6px;
      }

      .panel-actions {
        display: flex;
        gap: 8px;
      }

      .empty-avatar {
        font-size: 11px;
        color: var(--ed-on-surface-variant);
      }

      /* ---- Desktop responsive (1D) ---- */
      .welcome-layout {
        display: flex;
        flex-direction: column;
        gap: 20px;
      }

      .welcome-groups-col {
        display: flex;
        flex-direction: column;
        gap: 14px;
        min-width: 0;
      }

      .welcome-sidebar-col {
        display: none;
        flex-direction: column;
        gap: 16px;
        min-width: 0;
      }

      .mobile-only {
        display: flex;
        flex-direction: column;
        gap: 12px;
      }

      @media (min-width: 1024px) {
        .welcome-layout {
          display: grid;
          grid-template-columns: minmax(0, 1.85fr) minmax(320px, 1fr);
          gap: 28px;
          align-items: start;
        }

        .groups-stack {
          display: grid;
          grid-template-columns: repeat(2, minmax(0, 1fr));
          gap: 16px;
        }

        .mobile-only {
          display: none !important;
        }

        .welcome-sidebar-col {
          display: flex;
          position: sticky;
          top: 0;
        }
      }
    `
  ];

  static properties = {
    recentGroups: { state: true },
    summariesByUuid: { state: true },
    activePanel: { state: true },
    newGroupName: { state: true },
    newGroupCurrency: { state: true },
    joinCode: { state: true },
    isSubmitting: { state: true },
    _router: { state: true }
  };

  constructor() {
    super();
    this.recentGroups = this.getRecentGroups();
    this.summariesByUuid = {};
    this.activePanel = null; // null | 'create' | 'join'
    this.newGroupName = '';
    this.newGroupCurrency = 'ARS';
    this.joinCode = '';
    this.isSubmitting = false;
    this._router = null;
  }

  connectedCallback() {
    super.connectedCallback();
    this.loadGroupSummaries();
  }

  async loadGroupSummaries() {
    const groups = this.getRecentGroups();
    this.recentGroups = groups;
    if (groups.length === 0) return;

    const uuids = groups.map(g => g.uuid);

    // 1. Hidratar rápido desde caché local para sensación instantánea / offline
    const cachedMap = {};
    for (const uuid of uuids) {
      const cached = await getGroupFromCache(uuid);
      if (cached) {
        const totals = {};
        for (const exp of cached.expenses || []) {
          const curr = normalizeCurrency(exp.currency);
          totals[curr] = (totals[curr] || 0) + Number(exp.amount || 0);
        }
        const debts = cached.debts || [];
        cachedMap[uuid] = {
          id: cached.id,
          uuid: cached.uuid,
          name: cached.name,
          default_currency: normalizeCurrency(cached.default_currency || 'ARS'),
          people_count: (cached.people || []).length,
          initials: (cached.people || []).slice(0, 4).map(p => (p.name || '?').trim().charAt(0).toUpperCase()),
          totals_by_currency: totals,
          total_debts_count: debts.length,
          pending_debts_count: debts.filter(d => !d.is_paid).length,
        };
      }
    }
    if (Object.keys(cachedMap).length > 0) {
      this.summariesByUuid = { ...this.summariesByUuid, ...cachedMap };
    }

    // 2. Actualizar desde backend en una sola llamada
    try {
      const response = await fetch('/api/groups/summaries', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ uuids })
      });
      if (!response.ok) return;
      const summaries = await response.json();
      const nextMap = { ...this.summariesByUuid };
      const updatedRecent = [...this.recentGroups];
      let recentChanged = false;

      for (const s of summaries) {
        nextMap[s.uuid] = s;
        const idx = updatedRecent.findIndex(g => g.uuid === s.uuid);
        if (idx > -1 && updatedRecent[idx].name !== s.name) {
          updatedRecent[idx] = { ...updatedRecent[idx], name: s.name };
          recentChanged = true;
        }
      }
      this.summariesByUuid = nextMap;
      if (recentChanged) {
        localStorage.setItem(RECENT_GROUPS_KEY, JSON.stringify(updatedRecent));
        this.recentGroups = updatedRecent;
      }
    } catch (error) {
      console.warn('No se pudieron actualizar los resúmenes de grupos (posiblemente offline):', error);
    }
  }

  render() {
    const count = this.recentGroups.length;
    const countLabel = count === 1 ? '1 grupo' : `${count} grupos`;

    return html`
      <div class="page-shell desktop-wide">
        <header class="page-header">
          <div class="brand-lockup">
            <div class="brand-mark">${ICONS.brandLogo()}</div>
            <div style="min-width:0;">
              <p class="eyebrow">Bitácora compartida</p>
              <h1 class="headline-lg">Divisor de Gastos</h1>
            </div>
          </div>
          <button
            class="ed-btn-icon dark"
            type="button"
            aria-label="Configuración"
            @click=${() => this._router.navigate('/config')}
          >
            ${ICONS.settings()}
          </button>
        </header>

        <main class="page-main welcome-layout">
          <section class="welcome-groups-col" aria-labelledby="grupos-heading">
            <div class="section-heading">
              <h2 id="grupos-heading" class="headline-md">Grupos Recientes</h2>
              ${count > 0 ? html`<span class="label-sm text-muted">${countLabel}</span>` : ''}
            </div>

            ${count > 0
              ? html`
                <div class="groups-stack">
                  ${this.recentGroups.map((group, idx) => this.renderGroupCard(group, idx))}
                </div>
              `
              : html`
                <div class="ed-card">
                  <div class="ed-empty" style="padding: 28px 16px;">
                    <div class="ed-empty-icon">${ICONS.globe()}</div>
                    <h3 class="title-md">Tu primera bitácora</h3>
                    <p>Creá un grupo para un viaje, un asado o los gastos de casa, o unite con un código.</p>
                  </div>
                </div>
              `}
          </section>

          <section class="mobile-only" aria-label="Acciones de grupo">
            <div class="quick-actions-grid">
              <button
                type="button"
                class="ed-btn-primary"
                @click=${() => this.togglePanel('create')}
              >
                <span style="width:16px;height:16px;display:flex;">${ICONS.plus()}</span>
                <span>Crear grupo</span>
              </button>
              <button
                type="button"
                class="ed-btn-secondary"
                @click=${() => this.togglePanel('join')}
              >
                <span style="width:16px;height:16px;display:flex;">${ICONS.link()}</span>
                <span>Unirse con código</span>
              </button>
            </div>

            ${this.activePanel === 'create' ? this.renderCreatePanel(true) : ''}
            ${this.activePanel === 'join' ? this.renderJoinPanel(true) : ''}
          </section>

          <aside class="welcome-sidebar-col" aria-label="Crear o unirse a un grupo">
            ${this.renderCreatePanel(false)}
            ${this.renderJoinPanel(false)}
          </aside>
        </main>
      </div>
    `;
  }

  renderGroupCard(group, idx) {
    const summary = this.summariesByUuid[group.uuid];
    const peopleCount = summary?.people_count ?? null;
    const initials = summary?.initials || [];
    const totals = summary?.totals_by_currency || {};
    const totalEntries = Object.entries(totals);
    const hasExpenses = totalEntries.length > 0;
    const pendingCount = summary?.pending_debts_count || 0;
    const totalDebts = summary?.total_debts_count || 0;

    let badgeClass = 'neutral';
    let badgeText = summary ? 'Sin gastos' : 'Abierto';
    if (hasExpenses && pendingCount === 0 && totalDebts > 0) {
      badgeClass = 'success';
      badgeText = 'Todo saldado';
    } else if (pendingCount === 1) {
      badgeClass = 'warning';
      badgeText = '1 pago pendiente';
    } else if (pendingCount > 1) {
      badgeClass = 'error';
      badgeText = `${pendingCount} pagos pendientes`;
    } else if (hasExpenses && peopleCount < 2) {
      badgeClass = 'neutral';
      badgeText = 'En curso';
    } else if (hasExpenses && totalDebts === 0) {
      badgeClass = 'success';
      badgeText = 'Todo saldado';
    }

    const iconTones = ['tone-primary', 'tone-secondary', 'tone-neutral'];
    const iconTone = iconTones[idx % iconTones.length];
    const showConsolidated = summary?.settlement_mode === 'consolidated'
      && totalEntries.length > 1
      && Number(summary.consolidated_total) > 0;
    const totalLabel = showConsolidated
      ? `≈ ${formatMoney(summary.consolidated_total, summary.default_currency)}`
      : (hasExpenses
          ? totalEntries.map(([curr, amt]) => formatMoney(amt, curr)).join(' / ')
          : 'Sin gastos aún');

    const metaParts = [];
    if (peopleCount !== null) {
      metaParts.push(peopleCount === 1 ? '1 persona' : `${peopleCount} personas`);
    }
    if (summary?.default_currency) {
      metaParts.push(summary.default_currency);
    }

    return html`
      <article
        class="ed-card group-card animate-in"
        style="animation-delay: ${Math.min(idx * 45, 200)}ms;"
        @click=${() => this.joinGroup(group.uuid)}
      >
        <div class="group-card-head">
          <div class="group-card-identity">
            <div class="ed-cat-icon square ${iconTone}">${ICONS.globe()}</div>
            <div style="min-width:0;">
              <h3 class="title-md truncate">${summary?.name || group.name}</h3>
              <p class="group-card-meta">${metaParts.length > 0 ? metaParts.join(' · ') : 'Toca para abrir'}</p>
            </div>
          </div>
          <span class="ed-badge ${badgeClass}">${badgeText}</span>
        </div>

        <div class="group-total-strip">
          <span class="body-sm text-muted">Total compartido</span>
          <span class="group-total-values">${totalLabel}</span>
        </div>

        <div class="group-card-foot">
          ${initials.length > 0
            ? html`
              <div class="avatar-stack" aria-hidden="true">
                ${initials.slice(0, 3).map((letter, i) => html`
                  <span class="ed-avatar tone-${i % 4}">${letter}</span>
                `)}
                ${peopleCount > 3
                  ? html`<span class="ed-avatar tone-2">+${peopleCount - 3}</span>`
                  : ''}
              </div>
            `
            : html`<span class="body-sm empty-avatar">Sin integrantes</span>`}

          <div style="display:flex; align-items:center; gap:6px;">
            <button
              type="button"
              class="ed-btn-icon sm"
              aria-label="Compartir ${group.name}"
              @click=${(e) => {
                e.stopPropagation();
                this.shareGroup(group);
              }}
            >
              ${ICONS.share()}
            </button>
            <button
              type="button"
              class="ed-btn-icon sm danger"
              aria-label="Eliminar ${group.name}"
              @click=${(e) => {
                e.stopPropagation();
                this.confirmDelete(group);
              }}
            >
              ${ICONS.trash()}
            </button>
          </div>
        </div>
      </article>
    `;
  }

  renderCreatePanel(showClose = true) {
    return html`
      <div class="action-panel animate-in">
        <div class="action-panel-head">
          <h3 class="title-md">Nuevo grupo</h3>
          ${showClose
            ? html`
              <button type="button" class="ed-btn-icon sm" aria-label="Cerrar" @click=${() => { this.activePanel = null; }}>
                ${ICONS.close()}
              </button>
            `
            : ''}
        </div>

        <label class="field">
          <span class="label-md text-muted">Nombre del grupo</span>
          <input
            id=${showClose ? 'input-crear-grupo' : 'input-crear-grupo-desktop'}
            class="ed-input"
            type="text"
            placeholder="Ej: Viaje a Brasil 2026"
            .value=${this.newGroupName}
            @input=${(e) => { this.newGroupName = e.target.value; }}
            @keydown=${(e) => { if (e.key === 'Enter') this.createGroup(); }}
          />
        </label>

        <div class="field">
          <span class="label-md text-muted">Moneda principal</span>
          <div class="currency-pills" role="group" aria-label="Moneda principal">
            ${CURRENCY_LIST.map(curr => html`
              <button
                type="button"
                class="ed-chip sm ${this.newGroupCurrency === curr.code ? 'active' : ''}"
                @click=${() => { this.newGroupCurrency = curr.code; }}
              >
                ${curr.shortLabel}
              </button>
            `)}
          </div>
        </div>

        <div class="panel-actions">
          <button
            type="button"
            class="ed-btn-primary full"
            ?disabled=${this.isSubmitting}
            @click=${this.createGroup}
          >
            ${this.isSubmitting ? 'Creando...' : 'Crear y entrar'}
          </button>
        </div>
      </div>
    `;
  }

  renderJoinPanel(showClose = true) {
    return html`
      <div class="action-panel animate-in">
        <div class="action-panel-head">
          <h3 class="title-md">Unirse con código</h3>
          ${showClose
            ? html`
              <button type="button" class="ed-btn-icon sm" aria-label="Cerrar" @click=${() => { this.activePanel = null; }}>
                ${ICONS.close()}
              </button>
            `
            : ''}
        </div>

        <label class="field">
          <span class="label-md text-muted">Código del grupo</span>
          <input
            id=${showClose ? 'input-unirse-grupo' : 'input-unirse-grupo-desktop'}
            class="ed-input mono-code"
            type="text"
            placeholder="Pegá el código UUID del grupo"
            .value=${this.joinCode}
            @input=${(e) => { this.joinCode = e.target.value; }}
            @keydown=${(e) => { if (e.key === 'Enter') this.joinGroup(null); }}
          />
        </label>

        <button
          type="button"
          class="${showClose ? 'ed-btn-primary' : 'ed-btn-secondary'} full"
          ?disabled=${this.isSubmitting}
          @click=${() => this.joinGroup(null)}
        >
          ${this.isSubmitting ? 'Buscando...' : 'Unirse al grupo'}
        </button>
      </div>
    `;
  }

  togglePanel(panel) {
    this.activePanel = this.activePanel === panel ? null : panel;
    if (this.activePanel === 'create') {
      setTimeout(() => this.shadowRoot?.getElementById('input-crear-grupo')?.focus(), 80);
    } else if (this.activePanel === 'join') {
      setTimeout(() => this.shadowRoot?.getElementById('input-unirse-grupo')?.focus(), 80);
    }
  }

  async createGroup() {
    const groupName = this.newGroupName.trim();
    if (!groupName) {
      this.showAlert('Por favor, ingresá un nombre para el grupo.');
      return;
    }

    this.isSubmitting = true;
    try {
      const response = await fetch('/api/groups', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: groupName,
          default_currency: this.newGroupCurrency
        }),
      });
      const group = await response.json();
      if (!response.ok) throw new Error(group.error || 'Error al crear el grupo');

      this.saveRecentGroup(group);
      this._router.navigate(`/group/${group.uuid}`);
    } catch (error) {
      this.showAlert(`No se pudo crear el grupo: ${error.message}`, 'Error');
    } finally {
      this.isSubmitting = false;
    }
  }

  async joinGroup(uuid) {
    const groupUuid = (uuid || this.joinCode || '').trim();
    if (!groupUuid) {
      this.showAlert('Por favor, ingresá un código de grupo válido.');
      return;
    }

    this.isSubmitting = true;
    try {
      const response = await fetch(`/api/groups/${groupUuid}`);
      const group = await response.json();
      if (!response.ok) throw new Error(group.error || 'Grupo no encontrado');

      this.saveRecentGroup(group);
      this._router.navigate(`/group/${group.uuid}`);
    } catch (error) {
      this.showAlert(`No se pudo unir al grupo: ${error.message}`, 'Error');
    } finally {
      this.isSubmitting = false;
    }
  }

  async confirmDelete(group) {
    const actionSheet = document.createElement('ion-action-sheet');
    actionSheet.header = `Eliminar "${group.name}"`;
    actionSheet.buttons = [
      {
        text: 'Eliminar para todos',
        role: 'destructive',
        handler: () => {
          this.deleteGroupForAll(group);
        },
      },
      {
        text: 'Eliminar sólo de mi lista',
        handler: () => {
          this.deleteGroupFromMyList(group);
        },
      },
      {
        text: 'Cancelar',
        role: 'cancel',
      },
    ];
    document.body.appendChild(actionSheet);
    await actionSheet.present();
  }

  deleteGroupFromMyList(group) {
    let recentGroups = this.getRecentGroups();
    recentGroups = recentGroups.filter(g => g.uuid !== group.uuid);
    localStorage.setItem(RECENT_GROUPS_KEY, JSON.stringify(recentGroups));
    this.recentGroups = recentGroups;
    const nextSummaries = { ...this.summariesByUuid };
    delete nextSummaries[group.uuid];
    this.summariesByUuid = nextSummaries;
  }

  async deleteGroupForAll(group) {
    try {
      const response = await fetch(`/api/groups/${group.uuid}`, {
        method: 'DELETE',
      });
      if (!response.ok) {
        const error = await response.json();
        throw new Error(error.error || 'Error al eliminar el grupo');
      }
      this.deleteGroupFromMyList(group);
      this.presentToast('Grupo eliminado.', 'success');
    } catch (error) {
      this.showAlert(`No se pudo eliminar el grupo: ${error.message}`, 'Error');
    }
  }

  getRecentGroups() {
    try {
      return JSON.parse(localStorage.getItem(RECENT_GROUPS_KEY)) || [];
    } catch {
      return [];
    }
  }

  saveRecentGroup(group) {
    let recentGroups = this.getRecentGroups();
    recentGroups = recentGroups.filter(g => g.uuid !== group.uuid);
    recentGroups.unshift({ id: group.id, name: group.name, uuid: group.uuid });
    localStorage.setItem(RECENT_GROUPS_KEY, JSON.stringify(recentGroups.slice(0, 10)));
    this.recentGroups = recentGroups.slice(0, 10);
  }

  async showAlert(message, header = 'Atención') {
    const alert = document.createElement('ion-alert');
    alert.header = header;
    alert.message = message;
    alert.buttons = ['OK'];
    document.body.appendChild(alert);
    await alert.present();
  }

  async shareGroup(group) {
    const shareData = {
      title: `Únete a mi grupo: ${group.name}`,
      text: `Usa este código para unirte al grupo y dividir gastos: ${group.uuid}`,
      url: `${window.location.origin}?join=${group.uuid}`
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

customElements.define('welcome-view', WelcomeView);
