import { app, auth } from './firebase.js';
import { getFunctions, httpsCallable } from 'https://www.gstatic.com/firebasejs/10.7.1/firebase-functions.js';

const functions = getFunctions(app, 'us-central1');
const pending = new Map();
const UNCONFIRMED_FINANCE_CODES = new Set([
    'functions/unavailable', 'functions/deadline-exceeded', 'functions/internal',
    'functions/unknown', 'functions/cancelled', 'finance/unconfirmed'
]);

function operationKey(name, data) {
    return `${auth.currentUser?.uid || ''}:${name}:${JSON.stringify(data)}`;
}

function getStoredOperationId(key) {
    try { return sessionStorage.getItem(`finance:${key}`); } catch { return null; }
}

export function hasPendingFinanceOperation(name, data = {}) {
    const key = operationKey(name, data);
    return Boolean(pending.get(key) || getStoredOperationId(key));
}

export function isFinanceConfirmationPending(error) {
    return UNCONFIRMED_FINANCE_CODES.has(error?.code);
}

// Uma resposta perdida pode ser repetida sem voltar a cobrar a operação.
export async function callFinance(name, data = {}, {validateResponse} = {}) {
    const key = operationKey(name, data);
    let operationId = data.operationId || pending.get(key);
    if (!operationId) {
        operationId = getStoredOperationId(key) || crypto.randomUUID();
        pending.set(key, operationId);
        try { sessionStorage.setItem(`finance:${key}`, operationId); } catch {}
    }
    try {
        const response = await httpsCallable(functions, name)({...data, operationId});
        if (validateResponse && !validateResponse(response.data)) {
            throw Object.assign(new Error('A resposta da operação não foi confirmada.'), {code: 'finance/unconfirmed'});
        }
        pending.delete(key);
        try { sessionStorage.removeItem(`finance:${key}`); } catch {}
        return response.data;
    } catch (error) {
        if (!isFinanceConfirmationPending(error)) {
            pending.delete(key);
            try { sessionStorage.removeItem(`finance:${key}`); } catch {}
        }
        throw error;
    }
}

export function readMiniBalance(user, season) {
    const data = user?.[season] || {};
    return data['mini-gcoins'] ?? ((data.whowinsgCoins ?? 0) + (data.investimentosgCoins ?? 0));
}
