const NAMES = /\b(?:xeno|zeno|xenon|exo|exeno|gridgo|bot|robot)\b/g;
const PRINTING = /\b(?:print|printing|printer|tarpaulin|sticker|banner|order|price|deliver|delivery|pickup|paper|quote|file|design|size|color|colour)\b/;
const LEAD = /^(?:oh|um|uh|well|okay|ok|so|and|just|please|hi|hello|hey|yo|hiya|howdy|greetings)\s+/;
const TAIL = /\s+(?:today|right now|my friend|buddy|pal|there|man|bro|sir|friend)$/;

function normalize(text) {
  return String(text || '')
    .toLowerCase()
    .replace(/[’‘]/g, "'")
    .replace(/[^\p{L}\p{N}\s']/gu, ' ')
    .replace(NAMES, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function peel(line) {
  let current = line;
  for (let i = 0; i < 6; i += 1) {
    const next = current.replace(LEAD, '').replace(TAIL, '').replace(/\s+/g, ' ').trim();
    if (next === current) return current;
    current = next;
  }
  return current;
}

const HELLO = /^(?:hi|hello|hey|yo|hiya|howdy|greetings|good day)(?: there)?$/;
const MORNING = /^(?:good morning|morning)$/;
const AFTERNOON = /^(?:good afternoon|afternoon)$/;
const EVENING = /^(?:good evening|evening)$/;
const NIGHT = /^(?:good night|goodnight)$/;
const HOW = /^(?:how are you(?: doing)?|how're you|how r you|how you doing|how ya doing|how's it going|hows it going|how is it going|how's everything|hows everything|how's life|hows life|what's up|whats up|wassup|sup|how do you do|how have you been|how's your day|hows your day|how is your day|how was your day)$/;
const MEET = /^(?:(?:it is|it's|its) )?(?:nice|pleased|glad|good|great) to meet you(?: too)?$|^nice meeting you$|^pleasure to meet you$/;
const SEE = /^(?:good|nice|glad) to see you(?: too)?$|^long time no see$/;
const NAME = /^(?:what is your name|what's your name|whats your name|who are you|what are you)$/;
const THANKS = /^(?:thank you|thanks)(?: so much| a lot| very much)?$/;
const BYE = /^(?:bye|goodbye|good bye|see you|see you later|see ya|take care|have a (?:good|nice) day|have a good one)$/;

export function greetingAnswer(text) {
  const heard = normalize(text);
  if (!heard || PRINTING.test(heard)) return '';
  const line = peel(heard);
  if (!line || HELLO.test(line) || HELLO.test(heard)) return "Hi. I'm XENO. It's nice to hear you.";
  if (MORNING.test(line)) return "Good morning. I'm XENO, and I'm glad you're here.";
  if (AFTERNOON.test(line)) return "Good afternoon. I'm XENO. How can I help?";
  if (EVENING.test(line)) return "Good evening. I'm XENO. How can I help?";
  if (NIGHT.test(line)) return "Good night. I'm XENO. Rest well.";
  if (HOW.test(line)) return "I'm doing great, thank you. How are you?";
  if (MEET.test(line)) return "Nice to meet you too. I'm XENO.";
  if (SEE.test(line)) return "It's good to see you too.";
  if (NAME.test(line)) return "I'm XENO. I help with printing at GRIDGO.";
  if (THANKS.test(line)) return "You're welcome.";
  if (BYE.test(line)) return "Bye. Come back anytime.";
  return '';
}
