const normalize = (text) => text.normalize('NFKD').toLowerCase().replace(/[^a-z0-9]/g, '');

function distance(a, b) {
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i += 1) {
    const row = [i];
    for (let j = 1; j <= b.length; j += 1) {
      row[j] = Math.min(prev[j] + 1, row[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
    prev = row;
  }
  return prev[b.length];
}

const isCorrect = (guess, word) => { const g = normalize(guess); return g !== '' && g === normalize(word); };

function isClose(guess, word) {
  const a = normalize(guess);
  const b = normalize(word);
  return b.length > 2 && Math.abs(a.length - b.length) <= 1 && distance(a, b) === 1;
}

const isLetter = (ch) => /[a-z0-9]/i.test(ch);
const mask = (word, revealed) => [...word].map((ch, i) => (!isLetter(ch) || revealed.has(i) ? ch : '_'));

function hintPositions(word, count) {
  const letters = [...word].map((ch, i) => (isLetter(ch) ? i : -1)).filter((i) => i >= 0);
  const max = Math.min(count, Math.floor(letters.length / 2));
  return Array.from({ length: max }, () => letters.splice(Math.floor(Math.random() * letters.length), 1)[0]);
}

module.exports = { isCorrect, isClose, isLetter, mask, hintPositions };
