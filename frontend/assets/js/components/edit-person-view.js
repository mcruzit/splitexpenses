import { LitElement, html, css } from 'https://cdn.jsdelivr.net/gh/lit/dist@3/core/lit-core.min.js';
import { editorialStyles } from '../styles/editorial-styles.js';
import { ICONS } from '../constants.js';

class EditPersonView extends LitElement {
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
    `
  ];

  static properties = {
    person: { type: Object },
    _name: { state: true }
  };

  constructor() {
    super();
    this.person = null;
    this._name = '';
  }

  willUpdate(changedProps) {
    if (changedProps.has('person') && this.person) {
      this._name = this.person.name || '';
    }
  }

  firstUpdated() {
    const input = this.shadowRoot?.getElementById('input-nombre-persona');
    if (input) {
      setTimeout(() => input.focus(), 220);
    }
  }

  render() {
    return html`
      <div class="modal-shell">
        <header class="modal-header">
          <button type="button" class="ed-btn-icon dark" aria-label="Cerrar" @click=${() => this.dismiss()}>
            ${ICONS.close()}
          </button>
          <h1 class="title-md">Editar Persona</h1>
          <div style="width:38px;"></div>
        </header>

        <main class="modal-body">
          <div class="ed-card-muted">
            <label class="field">
              <span class="label-md text-muted">Nuevo nombre</span>
              <input
                id="input-nombre-persona"
                class="ed-input"
                type="text"
                maxlength="50"
                .value=${this._name}
                @input=${(e) => { this._name = e.target.value.slice(0, 50); }}
                @keydown=${(e) => { if (e.key === 'Enter') this.savePerson(); }}
              />
            </label>
          </div>
        </main>

        <footer class="modal-footer">
          <button type="button" class="ed-btn-primary full" @click=${this.savePerson}>
            Guardar Cambios
          </button>
        </footer>
      </div>
    `;
  }

  savePerson() {
    const name = this._name.trim();
    if (!name) {
      this.showAlert('Por favor, ingresá un nombre.');
      return;
    }
    this.dismiss({ id: this.person.id, name });
  }

  dismiss(data = null) {
    const modal = this.closest('ion-modal');
    if (modal) {
      modal.dismiss(data, data ? 'confirm' : 'cancel');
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

customElements.define('edit-person-view', EditPersonView);
