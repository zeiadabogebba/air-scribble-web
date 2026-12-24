module.exports = {
  FACES: ['orange', 'pink', 'blue', 'yellow', 'green', 'violet', 'mint', 'red'],
  OPTIONS: {
    rounds: [1, 2, 3, 4, 5, 6, 8, 10],
    drawTime: [30, 45, 60, 80, 100, 120, 150, 180],
    pickTime: [10, 15, 20, 30],
    hints: [0, 1, 2, 3, 4, 5],
    difficulty: ['easy', 'medium', 'hard', 'mixed'],
  },
  DEFAULT_SETTINGS: { rounds: 3, drawTime: 80, pickTime: 15, hints: 2, difficulty: 'mixed', showCamera: false },
  WORD_POINTS: { easy: 100, medium: 200, hard: 300 },
  SPEED_BONUS: 200,
  TIMING: { reveal: 6000, publicStart: 10000, publicRestart: 20000, reconnectGrace: 20000 },
  LIMITS: { minPlayers: 2, maxPlayers: 15, name: 16, message: 100 },
};
