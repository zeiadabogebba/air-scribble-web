const { WORD_POINTS } = require('../config/game');
const { isLetter } = require('./guess');
const WORDS = require('../config/words.json');

function chooseThree({ difficulty }, used) {
  const levels = difficulty === 'mixed' ? ['easy', 'medium', 'hard'] : [difficulty, difficulty, difficulty];
  const taken = new Set(used);
  return levels.map((level) => {
    const list = WORDS[level];
    const free = list.filter((w) => !taken.has(w));
    const from = free.length ? free : list;
    const word = from[Math.floor(Math.random() * from.length)];
    taken.add(word);
    return { word, level, points: WORD_POINTS[level], letters: [...word].filter(isLetter).length };
  });
}

module.exports = { chooseThree };
