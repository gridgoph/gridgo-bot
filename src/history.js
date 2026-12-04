const KEY = 'gridgo-answer-history';
const LIMIT = 40;

function questionKey(text) {
  return String(text || '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function loadHistory() {
  try {
    const parsed = JSON.parse(localStorage.getItem(KEY) || '[]');
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((item) => item && item.question && item.answer && item.key);
  } catch {
    return [];
  }
}

function saveHistory(items) {
  try {
    localStorage.setItem(KEY, JSON.stringify(items.slice(0, LIMIT)));
  } catch {
    /* storage is full or blocked */
  }
}

export function rememberAnswer(question, answer) {
  const key = questionKey(question);
  const text = String(answer || '').trim();
  if (!key || !text) return loadHistory();
  const items = loadHistory().filter((item) => item.key !== key);
  items.unshift({
    id: `${Date.now()}`,
    key,
    question: String(question).replace(/\s+/g, ' ').trim(),
    answer: text,
    at: Date.now(),
  });
  saveHistory(items);
  return items.slice(0, LIMIT);
}

export function recallAnswer(question) {
  const key = questionKey(question);
  if (!key) return '';
  const found = loadHistory().find((item) => item.key === key);
  return found ? found.answer : '';
}

const IMITATION_KEY = 'gridgo-imitation-history';

export function loadImitations() {
  try {
    const parsed = JSON.parse(localStorage.getItem(IMITATION_KEY) || '[]');
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((item) => item && item.line && item.key);
  } catch {
    return [];
  }
}

function saveImitations(items) {
  try {
    localStorage.setItem(IMITATION_KEY, JSON.stringify(items.slice(0, LIMIT)));
  } catch {
    /* storage is full or blocked */
  }
}

export function rememberImitation(line) {
  const text = String(line || '').replace(/\s+/g, ' ').trim();
  const key = questionKey(text);
  if (!key) return loadImitations();
  const items = loadImitations().filter((item) => item.key !== key);
  items.unshift({
    id: `${Date.now()}`,
    key,
    line: text,
    at: Date.now(),
  });
  saveImitations(items);
  return items.slice(0, LIMIT);
}
