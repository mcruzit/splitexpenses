const express = require('express');
const http = require('http');
const { WebSocketServer } = require('ws');
const webpush = require('web-push');
const cors = require('cors');
const db = require('./db');
const { addExpenseToGroup, updateExpense, deleteExpense } = require('./controllers/expenseController');
const { createGroup, getGroup, getGroupSummaries, updateGroup, deleteGroup } = require('./controllers/groupController');
const { toggleDebtPaidStatus, VALID_CURRENCIES, normalizeCurrency } = require('./controllers/debtController');
const { getExchangeRate } = require('./services/exchangeRateService');
const { addPersonToGroup, deletePerson, updatePerson } = require('./controllers/personController');
const { subscribePushNotification } = require('./controllers/pushController');
const { initialize, webSocket } = require('./services/notificationService');

const app = express();
const server = http.createServer(app); // Creamos un servidor HTTP a partir de la app de Express
const PORT = process.env.PORT || 3000;

// --- Configuración de Web Push ---
const vapidPublicKey = process.env.VAPID_PUBLIC_KEY;
const vapidPrivateKey = process.env.VAPID_PRIVATE_KEY;

if (!vapidPublicKey || !vapidPrivateKey) {
    console.warn("ADVERTENCIA: Las claves VAPID no están configuradas. Las notificaciones push no funcionarán.");
} else {
    webpush.setVapidDetails(
        'mailto:maximiliano.l.cruz@gmail.com', // Reemplaza con tu email
        vapidPublicKey,
        vapidPrivateKey
    );
}

// Middlewares
app.use(cors());
app.use(express.json());

app.get('/api/vapid-public-key', (req, res) => {
    if (!vapidPublicKey) {
        return res.status(500).send('La clave pública VAPID no está configurada en el servidor.');
    }
    res.send(vapidPublicKey);
});

app.post('/api/push/subscribe', subscribePushNotification);

app.get('/api/exchange-rates', async (req, res) => {
    const from = normalizeCurrency(req.query.from);
    const to = normalizeCurrency(req.query.to);
    if (!VALID_CURRENCIES.includes(from) || !VALID_CURRENCIES.includes(to)) {
        return res.status(400).json({ error: 'Moneda no soportada.' });
    }
    try {
        const rateInfo = await getExchangeRate(from, to);
        res.json(rateInfo);
    } catch (error) {
        console.error('Error fetching exchange rate:', error.message);
        res.status(503).json({ error: error.message || 'No se pudo obtener la cotización actual.' });
    }
});

app.post('/api/groups', createGroup);
app.post('/api/groups/summaries', getGroupSummaries);
app.get('/api/groups/:groupUuid', getGroup);
app.put('/api/groups/:groupUuid', updateGroup);
app.delete('/api/groups/:groupUuid', deleteGroup);

app.post('/api/groups/:groupUuid/people', addPersonToGroup);
app.put('/api/groups/:groupUuid/people/:personId', updatePerson);
app.delete('/api/groups/:groupUuid/people/:personId', deletePerson);

app.patch('/api/debts/:debtId/toggle', toggleDebtPaidStatus);

app.post('/api/groups/:groupUuid/expenses', addExpenseToGroup);
app.put('/api/groups/:groupUuid/expenses/:expenseId', updateExpense);
app.delete('/api/groups/:groupUuid/expenses/:expenseId', deleteExpense);

// --- WebSocket Server Setup ---
const wss = new WebSocketServer({ server });

wss.on('connection', webSocket);
initialize(vapidPublicKey);

db.initializeDb().then(() => {
    server.listen(PORT, () => { // Usamos server.listen en lugar de app.listen
        console.log(`Servidor corriendo en http://localhost:${PORT}`);
    });
}).catch(error => {
    console.error('Fallo al iniciar el servidor:', error);
    process.exit(1);
});
