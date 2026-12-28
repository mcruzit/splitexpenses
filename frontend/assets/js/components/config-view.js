import { LitElement, html, css } from 'https://cdn.jsdelivr.net/gh/lit/dist@3/core/lit-core.min.js';
import { getTheme, setTheme } from '../state.js';
import { editorialStyles } from '../styles/editorial-styles.js';
import { ICONS } from '../constants.js';

class ConfigView extends LitElement {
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

      .notif-head {
        display: flex;
        align-items: center;
        gap: 12px;
      }
    `
  ];

  static properties = {
    _router: { state: true },
    theme: { state: true },
    isSubscribing: { state: true },
  };

  constructor() {
    super();
    this._router = null;
    this.theme = getTheme();
    this.isSubscribing = false;
  }

  render() {
    return html`
      <div class="page-shell">
        <header class="page-header compact">
          <div class="header-left">
            <button
              type="button"
              class="ed-btn-icon dark"
              aria-label="Volver"
              @click=${() => this._router.navigate('/')}
            >
              ${ICONS.back()}
            </button>
            <h1 class="title-md">Configuración</h1>
          </div>
          <div style="width:38px;"></div>
        </header>

        <main class="page-main">
          <section class="ed-card animate-in">
            <div>
              <p class="eyebrow">Apariencia</p>
              <h2 class="title-md">Tema de color</h2>
            </div>
            <p class="body-sm text-muted" style="margin:0;">
              Elegí entre el estilo papel claro, modo oscuro cálido espresso o seguir el ajuste del sistema.
            </p>
            <div class="ed-segmented" role="radiogroup" aria-label="Tema de color">
              <button
                type="button"
                class="${this.theme === 'light' ? 'active' : ''}"
                @click=${() => this.changeTheme('light')}
              >
                Claro
              </button>
              <button
                type="button"
                class="${this.theme === 'dark' ? 'active' : ''}"
                @click=${() => this.changeTheme('dark')}
              >
                Oscuro
              </button>
              <button
                type="button"
                class="${this.theme === 'system' ? 'active' : ''}"
                @click=${() => this.changeTheme('system')}
              >
                Sistema
              </button>
            </div>
          </section>

          <section class="ed-card animate-in" style="animation-delay: 60ms;">
            <div class="notif-head">
              <div class="ed-cat-icon tone-secondary">${ICONS.bell()}</div>
              <div>
                <h2 class="title-md">Notificaciones</h2>
                <p class="body-sm text-muted" style="margin:2px 0 0;">Avisos en tiempo real cuando alguien suma o edita un gasto.</p>
              </div>
            </div>
            <button
              type="button"
              class="ed-btn-primary full"
              ?disabled=${this.isSubscribing}
              @click=${this.subscribeToNotifications}
            >
              ${this.isSubscribing ? 'Activando...' : 'Activar notificaciones'}
            </button>
          </section>
        </main>
      </div>
    `;
  }

  changeTheme(newTheme) {
    if (newTheme) {
      setTheme(newTheme);
      this.theme = newTheme;
    }
  }

  async subscribeToNotifications() {
    if (!('serviceWorker' in navigator) || !('PushManager' in window)) {
      return this.presentToast('Las notificaciones push no son soportadas por tu navegador.', 'danger');
    }

    this.isSubscribing = true;
    try {
      const permission = await window.Notification.requestPermission();
      if (permission !== 'granted') {
        throw new Error('Permiso de notificación no concedido.');
      }

      const recentGroups = JSON.parse(localStorage.getItem('gastos_grupos_recientes')) || [];
      if (recentGroups.length === 0) {
        return this.presentToast('No estás en ningún grupo para activar notificaciones.', 'warning');
      }

      const keyResponse = await fetch('/api/vapid-public-key');
      if (!keyResponse.ok) {
        throw new Error('No se pudo obtener la clave pública VAPID del servidor.');
      }
      const { public_key: vapidPublicKey } = await keyResponse.json();
      if (!vapidPublicKey) {
        throw new Error('Clave pública VAPID inválida.');
      }

      const registration = await navigator.serviceWorker.ready;
      let subscription = await registration.pushManager.getSubscription();

      if (!subscription) {
        subscription = await registration.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: this.urlBase64ToUint8Array(vapidPublicKey)
        });
      }

      const promises = recentGroups.map(group => {
        return fetch(`/api/groups/${group.uuid}/push/subscribe`, {
          method: 'POST',
          body: JSON.stringify({ subscription }),
          headers: { 'Content-Type': 'application/json' }
        });
      });

      const responses = await Promise.all(promises);
      if (responses.every(res => res.ok)) {
        this.presentToast('Notificaciones activadas para todos tus grupos.', 'success');
      } else {
        throw new Error('Algunas suscripciones fallaron.');
      }
    } catch (error) {
      console.error('Error subscribing to push notifications:', error);
      this.presentToast(`Error al activar notificaciones: ${error.message}`, 'danger');
    } finally {
      this.isSubscribing = false;
    }
  }

  urlBase64ToUint8Array(base64String) {
    const padding = '='.repeat((4 - base64String.length % 4) % 4);
    const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
    const rawData = window.atob(base64);
    const outputArray = new Uint8Array(rawData.length);
    for (let i = 0; i < rawData.length; ++i) {
      outputArray[i] = rawData.charCodeAt(i);
    }
    return outputArray;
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

customElements.define('config-view', ConfigView);
