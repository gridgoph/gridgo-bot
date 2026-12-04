const CEBUANO_WORDS = new Set([
  'ambot', 'asa', 'bai', 'balay', 'bitaw', 'bisaya', 'buntag', 'cebuano', 'daghan', 'daghang',
  'dili', 'dinhi', 'diha', 'eskwela', 'gabii', 'ganahan', 'gahapon', 'gani', 'gwapa', 'gwapo', 'gyud',
  'kabalo', 'kamo', 'naa', 'ngalan', 'nga', 'palihog',
  'higala', 'ikaw', 'imong', 'jud', 'kaayo', 'kaon', 'karon', 'kinsa', 'lagi', 'lami', 'maayo',
  'maayong', 'nako', 'ngano', 'nimo', 'nindot', 'og', 'palihug', 'palangga', 'pud', 'ugma',
  'unsa', 'unsaon', 'unya', 'wala',
]);

const TAGALOG_WORDS = new Set([
  'alam', 'ano', 'ayos', 'ayaw', 'bakit', 'din', 'dito', 'doon', 'gabi', 'gusto', 'hindi',
  'ikaw', 'ingat', 'ito', 'iyan', 'iyon', 'kailan', 'kamusta', 'kasi', 'kayo', 'kita', 'ko',
  'kumusta', 'lang', 'maganda', 'magandang', 'mahal', 'mga', 'mo', 'muna', 'naman', 'nasaan',
  'ng', 'niya', 'ninyo', 'opo', 'paalam', 'paano', 'pakiusap', 'po', 'pwede', 'rin', 'saan',
  'salamat', 'sige', 'sino', 'tagalog', 'tayo', 'umaga',
]);

const ENGLISH_WORDS = new Set([
  'a', 'about', 'an', 'and', 'are', 'be', 'can', 'color', 'do', 'does', 'for', 'from', 'good',
  'have', 'hello', 'hey', 'hi', 'how', 'i', 'in', 'is', 'it', 'just', 'like', 'me', 'morning',
  'my', 'need', 'no', 'not', 'of', 'ok', 'okay', 'on', 'or', 'our', 'paper', 'please', 'price',
  'print', 'printing', 'shop', 'size', 'thank', 'thanks', 'that', 'the', 'this', 'to', 'want',
  'was', 'we', 'what', 'when', 'where', 'why', 'with', 'yes', 'you', 'your',
]);

function wordsOf(text) {
  return String(text || '').toLowerCase().split(/[^\p{L}]+/u).filter(Boolean);
}

function listed(set, word) {
  if (set.has(word)) return true;
  if (word.length < 5) return false;
  for (const known of set) {
    if (known.length >= 5 && word.startsWith(known)) return true;
  }
  return false;
}

export function detectPhilippineLanguage(text) {
  const words = wordsOf(text);
  let cebuano = 0;
  let tagalog = 0;
  for (const word of words) {
    if (listed(CEBUANO_WORDS, word)) cebuano += 1;
    if (listed(TAGALOG_WORDS, word)) tagalog += 1;
  }
  if (cebuano > tagalog && cebuano > 0) return 'ceb';
  if (tagalog > 0) return 'tl';
  return '';
}

export function languageForImitation(text) {
  const detected = detectPhilippineLanguage(text);
  if (detected) return detected;
  const words = wordsOf(text);
  if (!words.length) return 'en';
  let english = 0;
  for (const word of words) {
    if (ENGLISH_WORDS.has(word)) english += 1;
  }
  if (english * 2 >= words.length) return 'en';
  return 'fil';
}

export function preferPhilippine(options) {
  const list = options.map((line) => String(line || '').replace(/\s+/g, ' ').trim()).filter(Boolean);
  if (!list.length) return '';
  let best = list[0];
  let bestRank = rankLine(best);
  for (const line of list.slice(1)) {
    const next = rankLine(line);
    if (next > bestRank) {
      best = line;
      bestRank = next;
    }
  }
  return best;
}

function rankLine(line) {
  const lang = languageForImitation(line);
  if (lang === 'en') return 0;
  return 10 + wordsOf(line).length;
}
